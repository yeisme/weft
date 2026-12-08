-- Rollback 007 M12 Topics, Modules, Creator Tasks & Deployments cleanly
DROP INDEX IF EXISTS deployments_recent;
DROP TABLE IF EXISTS deployments;

DROP INDEX IF EXISTS creator_tasks_project;
DROP INDEX IF EXISTS creator_tasks_topic;
DROP INDEX IF EXISTS creator_tasks_status_sort;
DROP TABLE IF EXISTS creator_tasks;

DROP INDEX IF EXISTS topic_modules_topic;
DROP TABLE IF EXISTS topic_modules;

DROP INDEX IF EXISTS topics_status_sort;
DROP TABLE IF EXISTS topics;
