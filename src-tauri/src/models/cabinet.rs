use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CabinetSettings {
    pub id: i64,
    pub cabinet_name: String,
    pub address: Option<String>,
    pub phone: Option<String>,
    pub doctor_name: Option<String>,
    pub doctor_specialty: Option<String>,
    pub doctor_order_number: Option<String>,
    pub logo_path: Option<String>,
    pub consultation_fee: f64,
    /// Tarifs CNAM officiels (source : CNAM Tunisie, tarifs conventionnels 2025)
    pub cnam_generaliste_fee: f64,
    pub cnam_specialiste_fee: f64,
    pub cnam_ticket_generaliste: f64,
    pub cnam_ticket_specialiste: f64,
    pub duration_consultation: i64,
    pub duration_control: i64,
    pub duration_follow_up: i64,
    pub duration_emergency: i64,
    pub created_at: String,
    pub updated_at: String,
    pub insurance_options: String,
}

#[derive(Debug, Deserialize)]
pub struct UpdateCabinetSettings {
    pub cabinet_name: Option<String>,
    pub address: Option<String>,
    pub phone: Option<String>,
    pub doctor_name: Option<String>,
    pub doctor_specialty: Option<String>,
    pub doctor_order_number: Option<String>,
    pub logo_path: Option<String>,
    pub consultation_fee: Option<f64>,
    pub cnam_generaliste_fee: Option<f64>,
    pub cnam_specialiste_fee: Option<f64>,
    pub cnam_ticket_generaliste: Option<f64>,
    pub cnam_ticket_specialiste: Option<f64>,
    pub duration_consultation: Option<i64>,
    pub duration_control: Option<i64>,
    pub duration_follow_up: Option<i64>,
    pub duration_emergency: Option<i64>,
    pub insurance_options: Option<String>,
}
