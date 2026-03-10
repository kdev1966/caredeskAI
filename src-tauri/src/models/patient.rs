use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Patient {
    pub id: i64,
    pub ref_number: String,
    pub cin: Option<String>,
    pub first_name: String,
    pub last_name: String,
    pub first_name_ar: Option<String>,
    pub last_name_ar: Option<String>,
    pub birth_date: Option<String>,
    pub gender: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub address: Option<String>,
    pub blood_type: Option<String>,
    pub insurance_type: String,
    pub cnam_number: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub file_number: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreatePatient {
    pub cin: Option<String>,
    pub first_name: String,
    pub last_name: String,
    pub first_name_ar: Option<String>,
    pub last_name_ar: Option<String>,
    pub birth_date: Option<String>,
    pub gender: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub address: Option<String>,
    pub blood_type: Option<String>,
    pub insurance_type: Option<String>,
    pub cnam_number: Option<String>,
    pub file_number: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdatePatient {
    pub cin: Option<String>,
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub first_name_ar: Option<String>,
    pub last_name_ar: Option<String>,
    pub birth_date: Option<String>,
    pub gender: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub address: Option<String>,
    pub blood_type: Option<String>,
    pub insurance_type: Option<String>,
    pub cnam_number: Option<String>,
    pub file_number: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PatientAllergy {
    pub id: i64,
    pub patient_id: i64,
    pub allergy: String,
    pub severity: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateAllergy {
    pub patient_id: i64,
    pub allergy: String,
    pub severity: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateAllergy {
    pub allergy: Option<String>,
    pub severity: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PatientHistory {
    pub id: i64,
    pub patient_id: i64,
    pub condition: String,
    pub diagnosed_date: Option<String>,
    pub notes: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateHistory {
    pub patient_id: i64,
    pub condition: String,
    pub diagnosed_date: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateHistory {
    pub condition: Option<String>,
    pub diagnosed_date: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct PatientWithDetails {
    pub patient: Patient,
    pub allergies: Vec<PatientAllergy>,
    pub history: Vec<PatientHistory>,
}

#[derive(Debug, Serialize)]
pub struct PaginatedResponse<T: Serialize> {
    pub data: Vec<T>,
    pub total: i64,
    pub page: i64,
    pub per_page: i64,
}
