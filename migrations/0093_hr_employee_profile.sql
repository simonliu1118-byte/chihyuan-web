ALTER TABLE hr_employees ADD COLUMN profile_details TEXT CHECK (profile_details IS NULL OR (json_valid(profile_details) AND json_type(profile_details) = 'object'));
ALTER TABLE hr_education ADD COLUMN graduation TEXT CHECK (graduation IN ('畢業','肄業'));

CREATE TABLE hr_employee_files (
  employee_id INTEGER NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('portrait','personnel-form')),
  file_id TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by INTEGER REFERENCES app_members(id) ON DELETE SET NULL,
  PRIMARY KEY (employee_id,kind)
);
