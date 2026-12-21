CREATE TABLE IF NOT EXISTS plots (
  plot_number text PRIMARY KEY,
  block text NOT NULL,
  size text NOT NULL,
  status text NOT NULL CHECK (status IN ('Available', 'Booked', 'Allotted'))
);

CREATE TABLE IF NOT EXISTS owners (
  plot_number text PRIMARY KEY REFERENCES plots(plot_number),
  name text NOT NULL
);

CREATE TABLE IF NOT EXISTS dealers (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  company text NOT NULL,
  UNIQUE (name, company)
);

CREATE TABLE IF NOT EXISTS dues (
  plot_number text PRIMARY KEY REFERENCES plots(plot_number),
  installments integer NOT NULL CHECK (installments >= 0),
  amount integer NOT NULL CHECK (amount >= 0)
);

CREATE TABLE IF NOT EXISTS approved_messages (
  id uuid PRIMARY KEY,
  source jsonb NOT NULL,
  approved_at timestamptz NOT NULL,
  approved_by text NOT NULL
);

CREATE TABLE IF NOT EXISTS department_records (
  message_id uuid NOT NULL REFERENCES approved_messages(id),
  position smallint NOT NULL,
  department text NOT NULL CHECK (department IN ('sales', 'finance', 'recovery', 'service', 'marketing', 'transfer')),
  record jsonb NOT NULL,
  PRIMARY KEY (message_id, position)
);

CREATE INDEX IF NOT EXISTS department_records_department_idx ON department_records (department);
