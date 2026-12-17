-- Busca aproximada por nome / razão social / nome fantasia e unicidade de documentos
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS contacts_name_trgm ON contacts USING gin (lower(name) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS companies_legal_name_trgm ON companies USING gin (lower(legal_name) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS companies_trade_name_trgm ON companies USING gin (lower(trade_name) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS contact_phones_e164_trgm ON contact_phones USING gin (e164 gin_trgm_ops);

CREATE UNIQUE INDEX IF NOT EXISTS contacts_org_cpf_unique ON contacts (organization_id, cpf) WHERE cpf IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS companies_org_cnpj_unique ON companies (organization_id, cnpj) WHERE cnpj IS NOT NULL AND deleted_at IS NULL;

-- trilha de auditoria somente inserção
CREATE OR REPLACE FUNCTION audit_logs_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs é somente inserção';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS audit_logs_no_update ON audit_logs;
CREATE TRIGGER audit_logs_no_update BEFORE UPDATE ON audit_logs FOR EACH ROW EXECUTE FUNCTION audit_logs_immutable();
