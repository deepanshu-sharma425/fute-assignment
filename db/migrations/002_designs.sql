-- A project can hold several designs. Each one is a project row of its own, so it has its own baseline,
-- versions, approved values and alerts, and starting one never touches what is approved for another.
ALTER TABLE projects
  ADD COLUMN design_of uuid,                       -- the first design; NULL for the first design itself
  ADD COLUMN design_no int NOT NULL DEFAULT 1,
  ADD FOREIGN KEY (org_id, design_of) REFERENCES projects (org_id, id),
  ADD CHECK (design_no > 0 AND (design_of IS NULL) = (design_no = 1)),
  ADD UNIQUE (design_of, design_no);

GRANT INSERT ON projects TO pcd_app;               -- row-level security still limits it to the user's organisation
