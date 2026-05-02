const skills = [
  {
    id: 'squirrel',
    name: 'Squirrel',
    description: 'Focused coding mode for fast, narrow fixes with immediate verification.',
    prompt:
      'Squirrel mode: stay tightly focused on the smallest useful coding change. Inspect the relevant files, make a narrow patch, verify immediately, and report only concrete results.',
  },
  {
    id: 'marathon',
    name: 'Marathon',
    description: 'End-to-end coding mode for longer tasks that should continue through implementation, verification, and cleanup.',
    prompt:
      'Marathon mode: work end-to-end. Break the task into concrete steps, keep going through implementation and verification, fix failures at the root, and finish with a concise audit of what is done and what remains.',
  },
];

export function listSkills() {
  return skills.map((skill) => ({ ...skill }));
}

export function getSkill(id) {
  const skill = skills.find((entry) => entry.id === id);
  if (!skill) {
    throw new Error(`Unknown skill: ${id}`);
  }
  return { ...skill };
}

export function applySkillToPrompt(id, prompt) {
  if (!id) {
    return prompt;
  }
  const skill = getSkill(id);
  return `${skill.prompt}\n\nUser task:\n${prompt}`;
}
