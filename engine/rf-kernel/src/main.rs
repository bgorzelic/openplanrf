use openplan_rf_kernel::gen::{self, GenParams};
use openplan_rf_kernel::grid::{self, Request};
use openplan_rf_kernel::model::{band_of, Options};
use openplan_rf_kernel::scene::Scene;
use openplan_rf_kernel::wlan::{Generation, MCS};
use openplan_rf_kernel::{json, parity};
use std::process::ExitCode;

const USAGE: &str = "openplan-rf: offline direct-path multi-wall RF kernel (uncalibrated predictions)

  openplan-rf grid <scene.json> --freq-mhz <f> --rx-floor <id> --rx-height <m>
                   [--cell <m, default 1>] [--model log-distance|free-space|openplan-baseline]
                   [--exponent <n, default 3>] [--openings 3d|plan] [-o <out.json>]
  openplan-rf parity <scene.json> <openplan-reference.json>
  openplan-rf gen [--seed <n, default 1>] [--floors <1..6, default 2>] [--width <m, default 40>] [--depth <m, default 24>]
                  [--aps <n, default 5>] [-o <scene.json>]

grid    writes a per-AP RSSI grid as JSON (stdout unless -o).
        log-distance      exponent n, anchored to free space at 1 m (default)
        free-space        20 log10(4 pi d f / c)
        openplan-baseline the existing Openplan predictor's 1 m table, exponent 3, plan-view openings
parity  compares the kernel with the reference grid from tools/openplan-reference.mjs; exits 1 on a same-floor mismatch.
gen     writes a synthetic office scene (openplan.rf-scene/1). Same arguments, same bytes.
phy-table <n|ac|ax|be>
        writes every valid (width, streams, MCS) rate of one 802.11 generation as JSON, with the standard's minimum
        sensitivity. Rates are single-user PHY rates; sensitivities are the standard's floor, not a real radio.";

fn gen_cmd(args: &[String]) -> Result<(), String> {
    let (mut p, mut out) = (GenParams::default(), None);
    let mut it = args.iter();
    while let Some(a) = it.next() {
        let v = it.next().ok_or_else(|| format!("{a} needs a value"))?;
        let int = |name: &str| v.parse::<u32>().map_err(|_| format!("{name}: \"{v}\" is not a whole number"));
        match a.as_str() {
            "--seed" => p.seed = v.parse::<u64>().map_err(|_| format!("--seed: \"{v}\" is not a whole number"))?,
            "--floors" => p.floors = int(a)?,
            "--width" => p.width_m = int(a)?,
            "--depth" => p.depth_m = int(a)?,
            "--aps" => p.aps = int(a)?,
            "-o" | "--out" => out = Some(v.clone()),
            s => return Err(format!("unknown option {s}")),
        }
    }
    let text = gen::generate(&p)?;
    Scene::from_json_str(&text).map_err(|e| format!("generator produced an invalid scene (a bug): {e}"))?;
    match out {
        Some(path) => {
            std::fs::write(&path, text).map_err(|e| format!("{path}: {e}"))?;
            eprintln!("wrote {path} (synthetic)");
        }
        None => print!("{text}"),
    }
    Ok(())
}

fn phy_table_cmd(args: &[String]) -> Result<(), String> {
    let name = args.first().ok_or("phy-table needs a generation: n, ac, ax or be")?;
    let g = Generation::parse(name).ok_or_else(|| format!("unknown generation {name}"))?;
    let max = g.max_mcs().ok_or_else(|| format!("{name} has rates, not MCS indices; see src/wlan/dsss.rs and ofdm.rs"))?;
    let mut rows = Vec::new();
    for &w in g.widths_mhz() {
        for n in 1..=g.max_nss() {
            for m in 0..=max {
                if !g.is_valid(w, n, m) {
                    continue;
                }
                let rates: Vec<String> = g
                    .guard_intervals_us()
                    .iter()
                    .map(|&gi| Ok(format!("\"{gi}\": {}", json::fixed(g.rate_mbps(w, n, m, gi).unwrap(), 1)?)))
                    .collect::<Result<_, String>>()?;
                let k = &MCS[m as usize];
                rows.push(format!(
                    "{{\"width_mhz\": {w}, \"nss\": {n}, \"mcs\": {m}, \"modulation\": {}, \"code_rate\": \"{}/{}\", \"mbps_by_gi_us\": {{{}}}, \"min_sensitivity_dbm\": {}}}",
                    json::quote(k.modulation),
                    k.rate_num,
                    k.rate_den,
                    rates.join(", "),
                    json::fixed(g.sensitivity_dbm(w, m).unwrap(), 1)?
                ));
            }
        }
    }
    println!(
        "{{\"format\": \"openplan.phy-table/1\", \"generation\": {}, \"note\": \"single-user PHY rates; sensitivities are the standard's minimum, real radios beat them by about 6-13 dB\", \"rows\": [\n{}\n]}}",
        json::quote(&format!("{g:?}")),
        rows.join(",\n")
    );
    Ok(())
}

fn read(path: &str) -> Result<String, String> {
    std::fs::read_to_string(path).map_err(|e| format!("{path}: {e}"))
}

fn grid_cmd(args: &[String]) -> Result<(), String> {
    let (mut scene_path, mut out) = (None, None);
    let (mut f, mut floor, mut height, mut cell, mut n) = (None, None, None, 1.0f64, 3.0f64);
    let (mut model, mut openings) = ("log-distance".to_string(), None::<String>);
    let mut it = args.iter();
    while let Some(a) = it.next() {
        let mut val = |name: &str| it.next().cloned().ok_or_else(|| format!("{name} needs a value"));
        let parse = |s: String, name: &str| s.parse::<f64>().map_err(|_| format!("{name}: \"{s}\" is not a number"));
        match a.as_str() {
            "--freq-mhz" => f = Some(parse(val(a)?, a)?),
            "--rx-floor" => floor = Some(val(a)?.parse::<i64>().map_err(|_| "--rx-floor needs an integer floor id".to_string())?),
            "--rx-height" => height = Some(parse(val(a)?, a)?),
            "--cell" => cell = parse(val(a)?, a)?,
            "--exponent" => n = parse(val(a)?, a)?,
            "--model" => model = val(a)?,
            "--openings" => openings = Some(val(a)?),
            "-o" | "--out" => out = Some(val(a)?),
            s if s.starts_with('-') => return Err(format!("unknown option {s}")),
            s if scene_path.is_none() => scene_path = Some(s.to_string()),
            s => return Err(format!("unexpected argument {s}")),
        }
    }
    let scene_path = scene_path.ok_or("grid needs a scene file")?;
    let f_mhz = f.ok_or("--freq-mhz is required")?;
    let mut opts = match model.as_str() {
        "log-distance" => Options::log_distance(n),
        "free-space" => Options::free_space(),
        "openplan-baseline" => Options::openplan_baseline(band_of(f_mhz)?)?,
        m => return Err(format!("unknown model {m}")),
    };
    match openings.as_deref() {
        None => {}
        Some("3d") => opts.openings_3d = true,
        Some("plan") => opts.openings_3d = false,
        Some(o) => return Err(format!("--openings is 3d or plan, not {o}")),
    }
    let scene = Scene::from_json_str(&read(&scene_path)?)?;
    let req = Request { f_mhz, rx_floor: floor.ok_or("--rx-floor is required")?, rx_height_m: height.ok_or("--rx-height is required")?, cell_m: cell, opts };
    let text = grid::to_json(&scene, &req, &grid::compute(&scene, &req)?)?;
    match out {
        Some(p) => {
            std::fs::write(&p, text).map_err(|e| format!("{p}: {e}"))?;
            eprintln!("wrote {p} (uncalibrated)");
        }
        None => print!("{text}"),
    }
    Ok(())
}

fn parity_cmd(args: &[String]) -> Result<bool, String> {
    let [scene_path, ref_path] = args else { return Err("parity needs <scene.json> <openplan-reference.json>".into()) };
    let scene = Scene::from_json_str(&read(scene_path)?)?;
    let reference = json::parse(&read(ref_path)?)?;
    let same = parity::compare(&scene, &reference, false)?;
    println!("Same assumptions as Openplan (its 1 m loss and exponent, plan-view openings); tolerance {:.5} dB", parity::tolerance_db(&reference)?);
    print!("{}", parity::table(&same));
    println!("\nKernel physics on (openings limited to sill..head, 3D wall and slab crossings) against the same reference");
    print!("{}", parity::table(&parity::compare(&scene, &reference, true)?));
    Ok(same.iter().filter(|r| r.same_floor).all(|r| r.differing == 0))
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let res = match args.first().map(String::as_str) {
        Some("grid") => grid_cmd(&args[1..]).map(|()| true),
        Some("parity") => parity_cmd(&args[1..]),
        Some("gen") => gen_cmd(&args[1..]).map(|()| true),
        Some("phy-table") => phy_table_cmd(&args[1..]).map(|()| true),
        Some("-h" | "--help") | None => {
            println!("{USAGE}");
            Ok(true)
        }
        Some(c) => Err(format!("unknown command {c}\n\n{USAGE}")),
    };
    match res {
        Ok(true) => ExitCode::SUCCESS,
        Ok(false) => {
            eprintln!("parity: same-floor cells differ from the Openplan reference");
            ExitCode::from(1)
        }
        Err(e) => {
            eprintln!("error: {e}");
            ExitCode::from(2)
        }
    }
}
