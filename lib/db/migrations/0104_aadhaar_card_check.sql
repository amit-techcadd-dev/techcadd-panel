-- An uploaded Aadhaar card (ID proof) keeps what its check found: the QR read and compared with the student
-- ({status: verified | mismatch | unreadable, cardName, problems[], acceptedBy?}). A card that did not match is
-- only kept when staff who may see ID proofs looked at it and chose to keep it (acceptedBy).
ALTER TABLE registration_documents ADD COLUMN IF NOT EXISTS id_check jsonb;
