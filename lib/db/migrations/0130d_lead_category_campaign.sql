-- Each lead category names the AiSensy WhatsApp campaign (Bulk WhatsApp → Set up campaigns) sent to a person the moment
-- a random call or lead is saved in that category, or moved into it (once per person and category). Required when a
-- category is added; the categories made before this are shown as "Not set" until head office picks one.
ALTER TABLE lead_categories ADD COLUMN IF NOT EXISTS campaign_id uuid REFERENCES wa_campaigns(id);
