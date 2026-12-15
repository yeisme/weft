-- Rollback 013: Prototype Studio & Designer Playbook Compounding Engine

CREATE TEMP TABLE _canvas_nodes_013_rb AS SELECT * FROM canvas_nodes WHERE kind != 'prototype';
CREATE TEMP TABLE _canvas_edges_013_rb AS
  SELECT e.id, e.board_id, e.source_node_id, e.target_node_id, e.label,
         CASE WHEN e.style = 'flow' THEN 'solid' ELSE e.style END AS style,
         e.color, e.created_at
  FROM canvas_edges e
  WHERE e.source_node_id IN (SELECT id FROM _canvas_nodes_013_rb)
    AND e.target_node_id IN (SELECT id FROM _canvas_nodes_013_rb);

DROP TABLE canvas_edges;
DROP TABLE canvas_nodes;

CREATE TABLE canvas_nodes (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL DEFAULT 'default',
  kind TEXT NOT NULL CHECK(kind IN ('task','asset','note','topic','digest','frame')),
  ref_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  body_md TEXT NOT NULL DEFAULT '',
  x REAL NOT NULL DEFAULT 0,
  y REAL NOT NULL DEFAULT 0,
  w REAL NOT NULL DEFAULT 260,
  h REAL NOT NULL DEFAULT 150,
  color TEXT NOT NULL DEFAULT '',
  collapsed INTEGER NOT NULL DEFAULT 0,
  z_index INTEGER NOT NULL DEFAULT 1,
  meta_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX canvas_nodes_board_z ON canvas_nodes(board_id, z_index);

CREATE TABLE canvas_edges (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL DEFAULT 'default',
  source_node_id TEXT NOT NULL REFERENCES canvas_nodes(id) ON DELETE CASCADE,
  target_node_id TEXT NOT NULL REFERENCES canvas_nodes(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT '',
  style TEXT NOT NULL DEFAULT 'solid' CHECK(style IN ('solid','dashed')),
  color TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX canvas_edges_board ON canvas_edges(board_id);

INSERT INTO canvas_nodes SELECT * FROM _canvas_nodes_013_rb;
INSERT INTO canvas_edges SELECT * FROM _canvas_edges_013_rb;

DROP TABLE _canvas_edges_013_rb;
DROP TABLE _canvas_nodes_013_rb;

DROP TABLE IF EXISTS tag_aliases;
DROP TABLE IF EXISTS distill_inbox;
DROP TABLE IF EXISTS taste_rules;
DROP TABLE IF EXISTS prompt_recipes;
DROP TABLE IF EXISTS pattern_cards;
DROP TABLE IF EXISTS prototype_annotations;
DROP TABLE IF EXISTS prototype_revisions;
DROP TABLE IF EXISTS prototype_screens;
DROP TABLE IF EXISTS prototypes;
DROP TABLE IF EXISTS design_systems;
