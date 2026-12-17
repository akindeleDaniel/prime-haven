-- Prepared for an authorized, read-only production review. Do not run during Task 07I.4A.
-- Aggregate counts only; no property content, identifiers or personal data are returned.
SELECT
  count(*) FILTER (WHERE p."submittedAt" IS NULL AND p."publishedAt" IS NULL) AS never_submitted,
  count(*) FILTER (WHERE p."submittedAt" IS NOT NULL OR p."publishedAt" IS NOT NULL) AS administrator_visible,
  count(*) FILTER (WHERE p."publishedAt" IS NOT NULL AND p."submittedAt" IS NULL) AS published_without_submission_timestamp,
  count(*) FILTER (WHERE p."submittedAt" IS NULL AND p."publishedAt" IS NULL AND p.status NOT IN ('DRAFT', 'ARCHIVED')) AS private_unexpected_status,
  count(*) FILTER (WHERE p."submittedAt" IS NULL AND p."publishedAt" IS NULL AND p.status = 'ARCHIVED') AS private_archived,
  count(*) FILTER (WHERE p."submittedAt" IS NULL AND p."publishedAt" IS NULL AND u."accountStatus" = 'DEACTIVATED') AS private_owned_by_deactivated_agent,
  count(*) FILTER (WHERE p."submittedAt" IS NULL AND p."publishedAt" IS NULL AND EXISTS (
    SELECT 1 FROM "Inquiry" i WHERE i."propertyId" = p.id
  )) AS private_with_dependent_inquiry
FROM "Property" p
JOIN "User" u ON u.id = p."ownerId";
