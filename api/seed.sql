INSERT INTO plots (plot_number, block, size, status) VALUES
  ('A-112', 'A', '5 marla', 'Available'),
  ('A-114', 'A', '5 marla', 'Available'),
  ('A-118', 'A', '5 marla', 'Available'),
  ('A-133', 'A', '5 marla', 'Allotted'),
  ('A-207', 'A', '5 marla', 'Allotted'),
  ('B-117', 'B', '10 marla', 'Allotted'),
  ('B-208', 'B', '10 marla', 'Allotted'),
  ('C-060', 'C', '5 marla', 'Available'),
  ('C-064', 'C', '5 marla', 'Booked'),
  ('D-302', 'D', '10 marla', 'Available')
ON CONFLICT DO NOTHING;

INSERT INTO owners (plot_number, name) VALUES
  ('A-133', 'Nadia Khan'),
  ('A-207', 'Farah Malik'),
  ('B-117', 'Zubair Ahmed'),
  ('B-208', 'Sara Qureshi'),
  ('C-064', 'Bilal Qasim')
ON CONFLICT DO NOTHING;

INSERT INTO dealers (name, company) VALUES
  ('Imran', 'Rehmat Estate'),
  ('Ayesha', 'Maple Properties'),
  ('Hamza', 'Blue Gate Real Estate')
ON CONFLICT DO NOTHING;

INSERT INTO dues (plot_number, installments, amount) VALUES
  ('A-133', 1, 125000),
  ('A-207', 0, 0),
  ('B-117', 3, 375000),
  ('B-208', 0, 0),
  ('C-064', 2, 150000)
ON CONFLICT DO NOTHING;
