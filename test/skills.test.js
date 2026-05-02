import assert from 'node:assert/strict';
import test from 'node:test';

import { applySkillToPrompt, getSkill, listSkills } from '../src/skills.js';

test('built-in coding skills include squirrel and marathon presets', () => {
  const skills = listSkills();
  const ids = skills.map((skill) => skill.id);

  assert.ok(ids.includes('squirrel'));
  assert.ok(ids.includes('marathon'));
  assert.match(getSkill('squirrel').description, /focused/i);
  assert.match(getSkill('marathon').description, /end-to-end/i);
});

test('skill prompt wrapper adds operating guidance without losing user prompt', () => {
  const prompt = applySkillToPrompt('marathon', 'implement provider auth');

  assert.match(prompt, /Marathon mode/);
  assert.match(prompt, /implement provider auth/);
});
