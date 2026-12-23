-- The built-in agent was seeded read_only, but nothing enforced it and the agent wrote anyway.
-- Now that read_only is enforced, keep that agent working as before. Other agents keep their value.
UPDATE acp_agents SET sandbox_mode = 'workspace_write'
WHERE id = 'agt_weft_byok' AND builtin = 1 AND sandbox_mode = 'read_only';
