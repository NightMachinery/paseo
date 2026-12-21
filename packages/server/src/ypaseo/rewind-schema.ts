import type { SchemaModule } from "../server/database/index.js";

// Register after timelineSchema. A retirement belongs to its scope, so deleting
// either the retirement or its scope also discards the saved conversation handle.
export const ypaseoRewindUndoSchema: SchemaModule = {
  name: "ypaseo_rewind_undo",
  migrations: [
    {
      up: (sql) =>
        sql.exec(`
      CREATE TABLE ypaseo_rewind_undo (
        scope_id INTEGER NOT NULL,
        seq INTEGER NOT NULL,
        undo TEXT NOT NULL,
        PRIMARY KEY (scope_id, seq),
        FOREIGN KEY (scope_id, seq) REFERENCES timeline_retirements (scope_id, seq) ON DELETE CASCADE
      );
    `),
    },
  ],
};
