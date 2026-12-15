ALTER TABLE "Amenity" ADD COLUMN "iconKey" TEXT;

ALTER TABLE "Amenity" ADD CONSTRAINT "Amenity_iconKey_supported_check"
  CHECK ("iconKey" IS NULL OR "iconKey" IN (
    'water', 'power', 'gate', 'fence', 'shield', 'cooling', 'pool',
    'gym', 'camera', 'parking', 'home', 'kitchen', 'service'
  ));

-- Populate only original catalogue rows. Existing names, status and relationships stay unchanged.
UPDATE "Amenity"
SET "iconKey" = CASE lower(btrim(name))
  WHEN 'water supply' THEN 'water'
  WHEN 'prepaid meter' THEN 'power'
  WHEN 'gated estate' THEN 'gate'
  WHEN 'perimeter fence' THEN 'fence'
  WHEN 'security' THEN 'shield'
  WHEN 'borehole' THEN 'water'
  WHEN 'generator' THEN 'power'
  WHEN 'air conditioning' THEN 'cooling'
  WHEN 'swimming pool' THEN 'pool'
  WHEN 'gym' THEN 'gym'
  WHEN 'cctv' THEN 'camera'
  WHEN 'parking' THEN 'parking'
  WHEN 'boys'' quarters' THEN 'home'
  WHEN 'fitted kitchen' THEN 'kitchen'
  WHEN 'serviced property' THEN 'service'
END
WHERE "iconKey" IS NULL
  AND lower(btrim(name)) IN (
    'water supply', 'prepaid meter', 'gated estate', 'perimeter fence',
    'security', 'borehole', 'generator', 'air conditioning',
    'swimming pool', 'gym', 'cctv', 'parking', 'boys'' quarters',
    'fitted kitchen', 'serviced property'
  );
