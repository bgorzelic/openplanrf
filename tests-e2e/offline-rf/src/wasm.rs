use super::Floorplan;
use std::cell::RefCell;

thread_local! {
    static FLOORPLAN: Floorplan = {
        let mut plan: Floorplan = serde_json::from_str(include_str!("../fixtures/five-ap.json"))
            .expect("bundled synthetic floorplan is valid");
        let coarse_step = plan.grid.step_m;
        plan.grid.step_m /= 8.0;
        plan.grid.columns *= 8;
        plan.grid.rows *= 8;
        for coordinate in &mut plan.grid.origin_m[..2] {
            *coordinate += (plan.grid.step_m - coarse_step) / 2.0;
        }
        plan
    };
    static OUTPUT: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
}

#[no_mangle]
pub extern "C" fn rf_columns() -> usize {
    FLOORPLAN.with(|plan| plan.grid.columns)
}

#[no_mangle]
pub extern "C" fn rf_rows() -> usize {
    FLOORPLAN.with(|plan| plan.grid.rows)
}

// The returned view remains valid until the next successful prediction.
#[no_mangle]
pub extern "C" fn rf_predict(index: usize, x: f64, y: f64) -> *const f64 {
    if !x.is_finite() || !y.is_finite() {
        return std::ptr::null();
    }
    FLOORPLAN.with(|plan| {
        let Some(ap) = plan.aps.get(index) else {
            return std::ptr::null();
        };
        let Ok(values) = plan.predict_layer(ap, [x, y, ap.position_m[2]]) else {
            return std::ptr::null();
        };
        OUTPUT.with(|output| {
            let mut output = output.borrow_mut();
            *output = values;
            output.as_ptr()
        })
    })
}
