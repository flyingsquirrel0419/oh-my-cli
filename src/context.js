import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const ignoredDirs = new Set([
  '.git',
  '.hg',
  '.svn',
  'node_modules',
  'dist',
  'build',
  'coverage',
  'target',
  '.next',
  '.turbo',
]);

const languageByExtension = new Map([
  ['.js', 'JavaScript'],
  ['.mjs', 'JavaScript'],
  ['.cjs', 'JavaScript'],
  ['.ts', 'TypeScript'],
  ['.tsx', 'TypeScript'],
  ['.jsx', 'JavaScript'],
  ['.json', 'JSON'],
  ['.md', 'Markdown'],
  ['.rs', 'Rust'],
  ['.go', 'Go'],
  ['.py', 'Python'],
  ['.sh', 'Shell'],
  ['.yml', 'YAML'],
  ['.yaml', 'YAML'],
]);

export async function buildWorkspaceContext({ cwd = process.cwd(), maxFiles = 200 } = {}) {
  const root = path.resolve(cwd);
  const files = [];
  await walk(root, root, files, maxFiles);

  const languages = {};
  for (const file of files) {
    const language = classify(file.path);
    languages[language] ||= { files: 0, bytes: 0 };
    languages[language].files += 1;
    languages[language].bytes += file.bytes;
  }

  const packageInfo = await readPackage(root);
  return {
    root,
    packageName: packageInfo?.name,
    scripts: packageInfo?.scripts || {},
    fileCount: files.length,
    totalBytes: files.reduce((sum, file) => sum + file.bytes, 0),
    languages,
    files: files.sort((a, b) => a.path.localeCompare(b.path)),
  };
}

export function renderWorkspaceContext(context) {
  const lines = [
    `Root: ${context.root}`,
    `Package: ${context.packageName || 'none'}`,
    `Files: ${context.fileCount}`,
    `Bytes: ${context.totalBytes}`,
    '',
    'Languages:',
  ];
  for (const [language, info] of Object.entries(context.languages)) {
    lines.push(`  ${language}: ${info.files} files, ${info.bytes} bytes`);
  }
  lines.push('', 'Files:');
  for (const file of context.files.slice(0, 40)) {
    lines.push(`  ${file.path} (${file.bytes} bytes)`);
  }
  if (context.files.length > 40) {
    lines.push(`  ... ${context.files.length - 40} more`);
  }
  return `${lines.join('\n')}\n`;
}

async function walk(root, dir, files, maxFiles) {
  if (files.length >= maxFiles) {
    return;
  }
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (files.length >= maxFiles) {
      return;
    }
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!ignoredDirs.has(entry.name)) {
        await walk(root, fullPath, files, maxFiles);
      }
      continue;
    }
    if (!entry.isFile()) {
      continue;
    }
    const info = await stat(fullPath);
    files.push({
      path: path.relative(root, fullPath),
      bytes: info.size,
    });
  }
}

async function readPackage(root) {
  try {
    return JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

function classify(filePath) {
  return languageByExtension.get(path.extname(filePath).toLowerCase()) || 'Other';
}
