use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Appointment {
    pub id: i64,
    pub patient_id: i64,
    pub doctor_id: i64,
    pub date: String,
    pub start_time: String,
    pub end_time: String,
    #[serde(rename = "type")]
    pub appointment_type: String,
    pub status: String,
    pub fee: f64,
    pub reason: Option<String>,
    pub notes: Option<String>,
    pub arrived_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub patient_name: Option<String>,
    pub insurance_type: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreateAppointment {
    pub patient_id: i64,
    pub doctor_id: i64,
    pub date: String,
    pub start_time: String,
    pub end_time: String,
    pub appointment_type: Option<String>,
    pub fee: Option<f64>,
    pub reason: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateAppointment {
    pub patient_id: Option<i64>,
    pub doctor_id: Option<i64>,
    pub date: Option<String>,
    pub start_time: Option<String>,
    pub end_time: Option<String>,
    pub appointment_type: Option<String>,
    pub status: Option<String>,
    pub fee: Option<f64>,
    pub reason: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct AppointmentFilters {
    pub date: Option<String>,
    pub date_from: Option<String>,
    pub date_to: Option<String>,
    pub status: Option<String>,
    pub doctor_id: Option<i64>,
    pub patient_id: Option<i64>,
    pub insurance_type: Option<String>,
    pub page: Option<i64>,
    pub per_page: Option<i64>,
}

// ── Doctor schedule models ──────────────────────────────────────────────────

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DoctorSchedule {
    pub id: i64,
    pub doctor_id: i64,
    pub day_of_week: i64,
    pub start_time: String,
    pub end_time: String,
    pub is_working: bool,
    pub is_afternoon: bool,
    pub start_time2: Option<String>,
    pub end_time2: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct SaveDoctorSchedule {
    pub day_of_week: i64,
    pub start_time: String,
    pub end_time: String,
    pub is_working: bool,
    pub is_afternoon: bool,
    pub start_time2: Option<String>,
    pub end_time2: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DoctorAbsence {
    pub id: i64,
    pub doctor_id: i64,
    pub date_from: String,
    pub date_to: String,
    pub reason: Option<String>,
}

// ── Appointment reason models ───────────────────────────────────────────────

#[derive(Debug, Serialize, Clone)]
pub struct AppointmentReason {
    pub id: i64,
    pub label: String,
    pub sort_order: i64,
}
