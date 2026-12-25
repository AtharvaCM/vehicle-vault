-- What the pump shows beside the rate: the density of the fuel, in kg/m³.
-- Additive, and empty for every log there is, so nothing needs a new revision.
ALTER TABLE "FuelLog" ADD COLUMN "density" DECIMAL(6,2);
