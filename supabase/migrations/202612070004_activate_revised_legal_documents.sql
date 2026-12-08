-- Required for the legal consent release. The frontend sends Terms 2.0 and
-- Privacy 2.0, which the database rejects until these versions are activated.
-- Apply after migrations 0001 through 0003 in the coordinated release window.
-- Earlier receipts remain available for history.
UPDATE legal.release SET terms_version = '2.0', privacy_version = '2.0';
