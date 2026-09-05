use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Consultation {
    pub id: i64,
    pub patient_id: i64,
    pub doctor_id: i64,
    pub appointment_id: Option<i64>,
    pub diagnosis: Option<String>,
    pub code_diagnostic: Option<String>,
    pub prescription: Option<String>,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub blood_pressure: Option<String>,
    pub weight: Option<f64>,
    pub temperature: Option<f64>,
    pub heart_rate: Option<i64>,
    pub patient_name: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreateConsultation {
    pub patient_id: i64,
    pub doctor_id: i64,
    pub appointment_id: Option<i64>,
    pub diagnosis: Option<String>,
    pub code_diagnostic: Option<String>,
    pub prescription: Option<String>,
    pub notes: Option<String>,
    pub blood_pressure: Option<String>,
    pub weight: Option<f64>,
    pub temperature: Option<f64>,
    pub heart_rate: Option<i64>,
}
