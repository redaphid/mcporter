import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pathsForImport } from '../src/config-imports.js';

describe('pathsForImport claude-code ancestry walk', () => {
  const homeDir = path.join(os.tmpdir(), 'mcporter-ancestry-home');

  beforeEach(() => {
    vi.spyOn(os, 'homedir').mockReturnValue(homeDir);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('includes .mcp.json from rootDir and each ancestor up to filesystem root', () => {
    const rootDir = path.join(homeDir, 'projects', 'my-app');
    const paths = pathsForImport('claude-code', rootDir);

    expect(paths).toContain(path.join(rootDir, '.mcp.json'));
    expect(paths).toContain(path.join(homeDir, 'projects', '.mcp.json'));
    expect(paths).toContain(path.join(homeDir, '.mcp.json'));
  });

  it('places .mcp.json paths before .claude/ settings paths', () => {
    const rootDir = path.join(homeDir, 'projects', 'my-app');
    const paths = pathsForImport('claude-code', rootDir);

    const mcpJsonIndex = paths.indexOf(path.join(rootDir, '.mcp.json'));
    const settingsIndex = paths.indexOf(path.resolve(rootDir, '.claude', 'settings.local.json'));

    expect(mcpJsonIndex).toBeGreaterThanOrEqual(0);
    expect(settingsIndex).toBeGreaterThanOrEqual(0);
    expect(mcpJsonIndex).toBeLessThan(settingsIndex);
  });

  it('deduplicates when rootDir is the home directory', () => {
    const paths = pathsForImport('claude-code', homeDir);

    const mcpJsonOccurrences = paths.filter((p) => p === path.join(homeDir, '.mcp.json'));
    expect(mcpJsonOccurrences).toHaveLength(1);
  });

  it('does not add .mcp.json ancestry for non-claude-code import kinds', () => {
    const rootDir = path.join(homeDir, 'projects', 'my-app');
    const cursorPaths = pathsForImport('cursor', rootDir);

    expect(cursorPaths).not.toContain(path.join(homeDir, '.mcp.json'));
  });
});

describe('pathsForImport on Windows', () => {
  const homeDir = path.join(os.tmpdir(), 'mcporter-win-home');
  const appData = path.join(homeDir, 'AppData', 'Roaming');

  beforeEach(() => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('win32');
    vi.spyOn(os, 'homedir').mockReturnValue(homeDir);
    process.env.HOME = homeDir;
    process.env.USERPROFILE = homeDir;
    process.env.APPDATA = appData;
    process.env.XDG_CONFIG_HOME = '';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.HOME;
    delete process.env.USERPROFILE;
    delete process.env.APPDATA;
    delete process.env.XDG_CONFIG_HOME;
  });

  it('includes Windows Cursor directories and workspace override', () => {
    const rootDir = 'C:/repo';
    const paths = pathsForImport('cursor', rootDir);
    expect(paths).toContain(path.resolve(rootDir, '.cursor', 'mcp.json'));
    expect(paths).toContain(path.join(homeDir, '.cursor', 'mcp.json'));
    expect(paths).toContain(path.join(appData, 'Cursor', 'User', 'mcp.json'));
  });

  it('includes Windows windsuf configs across Codeium directories', () => {
    const rootDir = 'C:/repo';
    const paths = pathsForImport('windsurf', rootDir);
    expect(paths).toContain(path.join(appData, 'Codeium', 'windsurf', 'mcp_config.json'));
    expect(paths).toContain(path.join(homeDir, '.codeium', 'windsurf', 'mcp_config.json'));
  });

  it('prefers workspace .vscode/mcp.json before user-level VS Code configs', () => {
    const rootDir = 'C:/repo';
    const paths = pathsForImport('vscode', rootDir);
    expect(paths[0]).toBe(path.resolve(rootDir, '.vscode', 'mcp.json'));
    expect(paths).toContain(path.join(appData, 'Code', 'User', 'mcp.json'));
    expect(paths).toContain(path.join(appData, 'Code - Insiders', 'User', 'mcp.json'));
  });
});
