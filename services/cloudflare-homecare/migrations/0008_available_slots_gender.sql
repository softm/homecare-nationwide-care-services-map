ALTER TABLE institution_profiles ADD COLUMN available_slots_male INTEGER CHECK (available_slots_male IS NULL OR available_slots_male BETWEEN 0 AND 100000);
ALTER TABLE institution_profiles ADD COLUMN available_slots_female INTEGER CHECK (available_slots_female IS NULL OR available_slots_female BETWEEN 0 AND 100000);
