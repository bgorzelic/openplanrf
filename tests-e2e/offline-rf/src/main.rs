use openplan_offline_rf::Floorplan;
use std::{env, error::Error, fs, io, process::ExitCode};

fn run() -> Result<(), Box<dyn Error>> {
    let mut args = env::args_os().skip(1);
    let path = args
        .next()
        .ok_or("usage: openplan-offline-rf <floorplan.json>")?;
    if args.next().is_some() {
        return Err("usage: openplan-offline-rf <floorplan.json>".into());
    }
    let floorplan: Floorplan = serde_json::from_slice(&fs::read(&path)?)?;
    let output = floorplan.predict()?;
    serde_json::to_writer_pretty(io::stdout().lock(), &output)?;
    println!();
    Ok(())
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("openplan-offline-rf: {error}");
            ExitCode::FAILURE
        }
    }
}
