-- Existing and ordinary sessions keep their original fixed expiration.
ALTER TABLE admin_sessions ADD COLUMN absolute_expires INTEGER;

CREATE TRIGGER revoke_sessions_on_password_change
AFTER UPDATE OF password_hash ON admin_credentials
WHEN NEW.password_hash <> OLD.password_hash
BEGIN
  DELETE FROM admin_sessions;
END;
