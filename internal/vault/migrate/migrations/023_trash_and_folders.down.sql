-- A version without these columns knows no folders in the trash. They come back into use rather than being lost.
DROP TABLE IF EXISTS trash_settings;
DROP INDEX IF EXISTS assets_in_trash;
DROP INDEX IF EXISTS collections_in_trash;
ALTER TABLE assets DROP COLUMN trash_root;
ALTER TABLE collections DROP COLUMN trash_root;
ALTER TABLE collections DROP COLUMN deleted_at;
ALTER TABLE collections DROP COLUMN note;
ALTER TABLE collections DROP COLUMN pin_position;
ALTER TABLE collections DROP COLUMN position;
