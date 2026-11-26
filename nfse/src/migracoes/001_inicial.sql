CREATE TABLE contas (
  id            SERIAL PRIMARY KEY,
  nome          TEXT NOT NULL,
  plano         TEXT NOT NULL DEFAULT 'gratuito',
  ativo         BOOLEAN NOT NULL DEFAULT TRUE,
  criado_em     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE usuarios (
  id            SERIAL PRIMARY KEY,
  conta_id      INTEGER NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
  nome          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  senha_hash    TEXT NOT NULL,
  papel         TEXT NOT NULL DEFAULT 'operador' CHECK (papel IN ('admin', 'operador')),
  ativo         BOOLEAN NOT NULL DEFAULT TRUE,
  criado_em     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE empresas (
  id                  SERIAL PRIMARY KEY,
  conta_id            INTEGER NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
  razao_social        TEXT NOT NULL,
  nome_fantasia       TEXT,
  documento           TEXT NOT NULL,
  inscricao_municipal TEXT,
  codigo_municipio    TEXT NOT NULL,
  cep                 TEXT,
  logradouro          TEXT,
  numero              TEXT,
  complemento         TEXT,
  bairro              TEXT,
  telefone            TEXT,
  email               TEXT,
  op_simp_nac         SMALLINT NOT NULL DEFAULT 1 CHECK (op_simp_nac IN (1, 2, 3)),
  reg_ap_trib_sn      SMALLINT NOT NULL DEFAULT 1 CHECK (reg_ap_trib_sn IN (1, 2, 3)),
  reg_esp_trib        SMALLINT NOT NULL DEFAULT 0,
  p_tot_trib_sn       NUMERIC(5,2) NOT NULL DEFAULT 0,
  p_tot_trib_fed      NUMERIC(5,2) NOT NULL DEFAULT 0,
  p_tot_trib_est      NUMERIC(5,2) NOT NULL DEFAULT 0,
  p_tot_trib_mun      NUMERIC(5,2) NOT NULL DEFAULT 0,
  ambiente            TEXT NOT NULL DEFAULT 'simulacao' CHECK (ambiente IN ('simulacao', 'homologacao', 'producao')),
  serie_dps           TEXT NOT NULL DEFAULT '1',
  prox_ndps           BIGINT NOT NULL DEFAULT 1,
  cert_pfx            TEXT,
  cert_senha          TEXT,
  cert_titular        TEXT,
  cert_documento      TEXT,
  cert_validade       TIMESTAMPTZ,
  cert_atualizado_em  TIMESTAMPTZ,
  ativo               BOOLEAN NOT NULL DEFAULT TRUE,
  criado_em           TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (conta_id, documento)
);

CREATE TABLE tomadores (
  id                  SERIAL PRIMARY KEY,
  conta_id            INTEGER NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
  empresa_id          INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  documento           TEXT NOT NULL,
  nome                TEXT NOT NULL,
  inscricao_municipal TEXT,
  email               TEXT,
  telefone            TEXT,
  cep                 TEXT,
  codigo_municipio    TEXT,
  logradouro          TEXT,
  numero              TEXT,
  complemento         TEXT,
  bairro              TEXT,
  criado_em           TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, documento)
);

CREATE TABLE servicos (
  id                  SERIAL PRIMARY KEY,
  conta_id            INTEGER NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
  empresa_id          INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  nome                TEXT NOT NULL,
  descricao           TEXT NOT NULL,
  c_trib_nac          TEXT NOT NULL,
  c_trib_mun          TEXT,
  c_nbs               TEXT,
  aliquota            NUMERIC(5,2),
  iss_retido          BOOLEAN NOT NULL DEFAULT FALSE,
  valor_padrao        NUMERIC(15,2),
  ibscbs_cst          TEXT,
  ibscbs_cclasstrib   TEXT,
  ibscbs_cindop       TEXT,
  criado_em           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE notas (
  id                  BIGSERIAL PRIMARY KEY,
  conta_id            INTEGER NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
  empresa_id          INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  tomador_id          INTEGER REFERENCES tomadores(id) ON DELETE SET NULL,
  ambiente            TEXT NOT NULL,
  serie               TEXT NOT NULL,
  ndps                BIGINT NOT NULL,
  id_dps              TEXT NOT NULL,
  status              TEXT NOT NULL CHECK (status IN ('processando', 'autorizada', 'rejeitada', 'pendente', 'cancelada')),
  competencia         DATE NOT NULL,
  valor_servico       NUMERIC(15,2) NOT NULL,
  valor_liquido       NUMERIC(15,2),
  descricao           TEXT NOT NULL,
  tomador_nome        TEXT,
  tomador_documento   TEXT,
  dados               JSONB NOT NULL,
  dps_xml             TEXT,
  nfse_xml            TEXT,
  chave               TEXT,
  numero_nfse         TEXT,
  erros               JSONB,
  alertas             JSONB,
  evento_xml          TEXT,
  cancel_motivo       TEXT,
  emitida_em          TIMESTAMPTZ,
  cancelada_em        TIMESTAMPTZ,
  criado_por          INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em           TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (conta_id, ambiente, id_dps)
);
CREATE INDEX notas_conta_empresa ON notas (conta_id, empresa_id, criado_em DESC);
CREATE INDEX notas_chave ON notas (chave);

CREATE TABLE auditoria (
  id          BIGSERIAL PRIMARY KEY,
  conta_id    INTEGER NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
  usuario_id  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  acao        TEXT NOT NULL,
  alvo        TEXT,
  detalhes    JSONB,
  criado_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX auditoria_conta ON auditoria (conta_id, criado_em DESC);
