-- Apply with the matching frontend only after the operator and effective
-- date have been approved. Existing receipts remain available for history.
UPDATE legal.release SET terms_version = '2.0', privacy_version = '2.0';
