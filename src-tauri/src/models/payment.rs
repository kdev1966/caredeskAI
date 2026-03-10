use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Payment {
    pub id: i64,
    pub patient_id: i64,
    pub consultation_id: Option<i64>,
    pub amount: f64,
    pub method: String,
    pub is_cnam: bool,
    pub cnam_amount: f64,
    pub status: String,
    pub notes: Option<String>,
    pub paid_at: String,
    pub created_at: String,
    pub appointment_id: Option<i64>,
    pub patient_name: Option<String>,
    pub cnam_paid_at: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreatePayment {
    pub patient_id: i64,
    pub consultation_id: Option<i64>,
    pub appointment_id: Option<i64>,
    pub amount: f64,
    pub method: Option<String>,
    pub status: Option<String>,
    pub is_cnam: Option<bool>,
    pub cnam_amount: Option<f64>,
    pub notes: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct CnamReportLine {
    pub date: Option<String>,
    pub patient_name: Option<String>,
    pub amount: f64,
    pub cnam_amount: f64,
    pub patient_share: f64,
    pub status: String,
    pub method: String,
}

#[derive(Debug, Serialize)]
pub struct MonthlyReportLine {
    pub date: Option<String>,
    pub patient_name: Option<String>,
    pub amount: f64,
    pub method: String,
    pub is_cnam: bool,
    pub cnam_amount: f64,
    pub patient_share: f64,
    pub status: String,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdatePayment {
    pub amount: f64,
    pub method: String,
    pub status: String,
    pub is_cnam: bool,
    pub cnam_amount: f64,
    pub notes: Option<String>,
}
