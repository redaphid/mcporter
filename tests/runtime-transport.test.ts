import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ServerDefinition } from '../src/config.js';
import * as oauthPersistence from '../src/oauth-persistence.js';
import { createClientContext } from '../src/runtime/transport.js';

const logger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
};

const clientInfo = { name: 'mcporter', version: '0.0.0-test' };

afterEach(() => {
  vi.restoreAllMocks();
});

function stubHttpDefinition(url: string): ServerDefinition {
  return {
    name: 'http-server',
    command: { kind: 'http', url: new URL(url) },
    source: { kind: 'local', path: '<adhoc>' },
  };
}

function stubHttpDefinitionWithAuth(url: string, auth?: string): ServerDefinition {
  return {
    name: 'http-server',
    command: { kind: 'http', url: new URL(url) },
    source: { kind: 'local', path: '<adhoc>' },
    auth,
  };
}

describe('createClientContext cached auth', () => {
  it('uses cached token for HTTP server without auth: oauth in definition', async () => {
    const definition = stubHttpDefinitionWithAuth('https://example.com/mcp');
    const readSpy = vi.spyOn(oauthPersistence, 'readCachedAccessToken').mockResolvedValue('cached-token-123');

    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    vi.spyOn(Client.prototype, 'connect').mockImplementation(async () => {});

    const context = await createClientContext(definition, logger, clientInfo, { allowCachedAuth: true });

    expect(readSpy).toHaveBeenCalledWith(definition, logger);
    expect(context.definition.command.kind).toBe('http');
    if (context.definition.command.kind === 'http') {
      expect(context.definition.command.headers?.Authorization).toBe('Bearer cached-token-123');
    }
  });

  it('uses cached token for HTTP server with auth: oauth in definition', async () => {
    const definition = stubHttpDefinitionWithAuth('https://example.com/mcp', 'oauth');
    const readSpy = vi.spyOn(oauthPersistence, 'readCachedAccessToken').mockResolvedValue('cached-token-456');

    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    vi.spyOn(Client.prototype, 'connect').mockImplementation(async () => {});

    const context = await createClientContext(definition, logger, clientInfo, { allowCachedAuth: true });

    expect(readSpy).toHaveBeenCalled();
    if (context.definition.command.kind === 'http') {
      expect(context.definition.command.headers?.Authorization).toBe('Bearer cached-token-456');
    }
  });

  it('skips cached auth when no tokens exist in vault', async () => {
    const definition = stubHttpDefinitionWithAuth('https://example.com/mcp');
    vi.spyOn(oauthPersistence, 'readCachedAccessToken').mockResolvedValue(undefined);

    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    vi.spyOn(Client.prototype, 'connect').mockImplementation(async () => {});

    const context = await createClientContext(definition, logger, clientInfo, { allowCachedAuth: true });

    if (context.definition.command.kind === 'http') {
      expect(context.definition.command.headers?.Authorization).toBeUndefined();
    }
  });

  it('skips cached auth when allowCachedAuth is false', async () => {
    const definition = stubHttpDefinitionWithAuth('https://example.com/mcp');
    const readSpy = vi.spyOn(oauthPersistence, 'readCachedAccessToken').mockResolvedValue('should-not-use');

    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    vi.spyOn(Client.prototype, 'connect').mockImplementation(async () => {});

    await createClientContext(definition, logger, clientInfo, { allowCachedAuth: false });

    expect(readSpy).not.toHaveBeenCalled();
  });

  it('does not overwrite existing Authorization header with cached token', async () => {
    const definition: ServerDefinition = {
      name: 'http-server',
      command: {
        kind: 'http',
        url: new URL('https://example.com/mcp'),
        headers: { Authorization: 'Bearer pre-existing' },
      },
      source: { kind: 'local', path: '<adhoc>' },
    };
    vi.spyOn(oauthPersistence, 'readCachedAccessToken').mockResolvedValue('cached-token');

    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    vi.spyOn(Client.prototype, 'connect').mockImplementation(async () => {});

    const context = await createClientContext(definition, logger, clientInfo, { allowCachedAuth: true });

    if (context.definition.command.kind === 'http') {
      expect(context.definition.command.headers?.Authorization).toBe('Bearer pre-existing');
    }
  });

  it('skips cached auth for stdio servers', async () => {
    const definition: ServerDefinition = {
      name: 'stdio-server',
      command: { kind: 'stdio', command: 'echo', args: [], cwd: '.' },
      source: { kind: 'local', path: '<adhoc>' },
    };
    const readSpy = vi.spyOn(oauthPersistence, 'readCachedAccessToken');

    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
    vi.spyOn(Client.prototype, 'connect').mockImplementation(async () => {});

    await createClientContext(definition, logger, clientInfo, { allowCachedAuth: true });

    expect(readSpy).not.toHaveBeenCalled();
  });

  it('gracefully handles readCachedAccessToken throwing', async () => {
    const definition = stubHttpDefinitionWithAuth('https://example.com/mcp');
    vi.spyOn(oauthPersistence, 'readCachedAccessToken').mockRejectedValue(new Error('vault corrupted'));

    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    vi.spyOn(Client.prototype, 'connect').mockImplementation(async () => {});

    const context = await createClientContext(definition, logger, clientInfo, { allowCachedAuth: true });

    if (context.definition.command.kind === 'http') {
      expect(context.definition.command.headers?.Authorization).toBeUndefined();
    }
  });
});

describe('createClientContext (HTTP)', () => {
  it('falls back to SSE when primary connect fails', async () => {
    const definition = stubHttpDefinition('https://example.com/mcp');
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { SSEClientTransport } = await import('@modelcontextprotocol/sdk/client/sse.js');
    const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');

    const clientConnect = vi
      .spyOn(Client.prototype, 'connect')
      .mockImplementationOnce(async (transport) => {
        expect(transport).toBeInstanceOf(StreamableHTTPClientTransport);
        throw new Error('network down');
      })
      .mockImplementationOnce(async (transport) => {
        expect(transport).toBeInstanceOf(SSEClientTransport);
      });

    const context = await createClientContext(definition, logger, clientInfo, { maxOAuthAttempts: 0 });

    expect(context.transport).toBeInstanceOf(SSEClientTransport);
    expect(clientConnect).toHaveBeenCalledTimes(2);
  });

  it.skip('promotes ad-hoc HTTP servers to OAuth after unauthorized, then retries', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      return new Response(null, { status: 401, statusText: 'Unauthorized' });
    });
    const definition = stubHttpDefinition('https://example.com/secure');
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');

    const clientConnect = vi
      .spyOn(Client.prototype, 'connect')
      .mockImplementationOnce(async () => {
        throw new Error('SSE error: Non-200 status code (401)');
      })
      .mockImplementationOnce(async () => {});

    const context = await createClientContext(definition, logger, clientInfo, { maxOAuthAttempts: 1 });

    expect(context.definition.auth).toBe('oauth');
    expect(clientConnect).toHaveBeenCalledTimes(2);
    fetchSpy.mockRestore();
  });
});
