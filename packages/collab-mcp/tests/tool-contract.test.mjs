import assert from 'node:assert/strict';
import test from 'node:test';
import { COLLAB_TOOL_NAMES, COLLAB_TOOLS } from '../dist/index.js';

test('collab MCP exposes exactly the five frozen collaboration tools', () => {
  assert.deepEqual(COLLAB_TOOL_NAMES, [
    'board_post',
    'board_read',
    'handoff_write',
    'handoff_read',
    'task_status_update',
  ]);
  assert.equal(COLLAB_TOOLS.length, 5, 'the collaboration surface must not grow silently');
  assert.equal(Object.isFrozen(COLLAB_TOOLS), true, 'tool list must be a frozen constant');
  assert.equal(new Set(COLLAB_TOOL_NAMES).size, COLLAB_TOOLS.length, 'tool names are unique');
  for (const tool of COLLAB_TOOLS) {
    assert.ok(tool.description && tool.description.length > 10, tool.name + ' must describe itself');
  }
});
