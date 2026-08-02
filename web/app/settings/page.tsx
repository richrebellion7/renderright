'use client';

import { useEffect, useState } from 'react';
import useSWR from 'swr';
import { CheckCircle2, ExternalLink, Loader2, XCircle } from 'lucide-react';
import { TopBar } from '@/components/TopBar';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AI_PROVIDER_OPTIONS } from '@/lib/aiProviderCopy';
import type { AiProviderId, AiSettingsStatus } from '@/lib/types';

const fetcher = (url: string) => fetch(url).then((res) => res.json());

/**
 * The AI Connections experience (v2 productization, Part 5) — the only place a user
 * ever configures Design Review's AI provider. Nothing here mentions an environment
 * variable; a not-yet-configured state reads "No AI provider has been configured,"
 * never a missing-variable error.
 */
export default function SettingsPage() {
  const { data: status, mutate } = useSWR<AiSettingsStatus>('/api/settings/ai', fetcher);

  const [selectedProvider, setSelectedProvider] = useState<AiProviderId>('gemini');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('');
  const [testResult, setTestResult] = useState<{ ok: boolean; detail?: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    if (status?.configured && status.provider) {
      setSelectedProvider(status.provider);
      setModel(status.model ?? '');
    }
  }, [status]);

  const selectedOption = AI_PROVIDER_OPTIONS.find((option) => option.id === selectedProvider)!;

  async function handleTest() {
    setTesting(true);
    setTestResult(null);
    try {
      const response = await fetch('/api/settings/ai/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: selectedProvider, apiKey, model: model || undefined }),
      });
      const result = await response.json();
      setTestResult(result);
    } finally {
      setTesting(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    try {
      await fetch('/api/settings/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: selectedProvider, apiKey, model: model || undefined }),
      });
      setApiKey('');
      setTestResult(null);
      await mutate();
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove() {
    setRemoving(true);
    try {
      await fetch('/api/settings/ai', { method: 'DELETE' });
      setApiKey('');
      setModel('');
      setTestResult(null);
      await mutate();
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div className="min-h-screen">
      <TopBar />
      <main className="container max-w-2xl space-y-6 py-10">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Connect the services RenderRight can optionally use. Nothing here is required to run an analysis.
          </p>
        </div>

        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>AI Provider</CardTitle>
                <CardDescription>Powers Design Review — subjective visual/UX recommendations.</CardDescription>
              </div>
              {status?.configured ? (
                <Badge variant="success" className="flex items-center gap-1">
                  <CheckCircle2 className="h-3 w-3" /> Connected
                </Badge>
              ) : (
                <Badge variant="secondary">Not configured</Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {status?.configured && (
              <p className="rounded-md border border-border bg-muted/30 p-3 text-sm text-foreground/80">
                Currently using{' '}
                <strong>{AI_PROVIDER_OPTIONS.find((option) => option.id === status.provider)?.label}</strong>
                {status.apiKeyLastFour && <> — key ending in <span className="font-mono">{status.apiKeyLastFour}</span></>}.
              </p>
            )}
            {!status?.configured && (
              <p className="text-sm text-muted-foreground">
                No AI provider has been configured. The deterministic pipeline (detection, repair, verification,
                the Engineering Timeline, GitHub) works fully without one — only Design Review needs this.
              </p>
            )}

            <div className="space-y-2">
              <p className="text-sm font-medium">Provider</p>
              <div className="grid grid-cols-2 gap-2">
                {AI_PROVIDER_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setSelectedProvider(option.id)}
                    className={`rounded-md border p-3 text-left text-sm transition-colors ${
                      selectedProvider === option.id
                        ? 'border-primary bg-primary/5 ring-1 ring-primary'
                        : 'border-border hover:border-primary/40'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 font-medium">
                      {option.label}
                      {option.recommended && (
                        <Badge variant="outline" className="text-[10px]">
                          Recommended
                        </Badge>
                      )}
                    </span>
                    <span className="mt-1 block text-xs text-muted-foreground">{option.description}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="apiKey" className="text-sm font-medium">
                  API Key
                </label>
                <a
                  href={selectedOption.getKeyUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1 text-xs text-primary hover:underline"
                >
                  Get a {selectedOption.label} key <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <input
                id="apiKey"
                type="password"
                autoComplete="off"
                value={apiKey}
                onChange={(event) => {
                  setApiKey(event.target.value);
                  setTestResult(null);
                }}
                placeholder={status?.configured ? 'Enter a new key to replace the current one' : 'Paste your API key'}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <details className="text-sm text-muted-foreground">
              <summary className="cursor-pointer select-none">Advanced: override model</summary>
              <input
                type="text"
                value={model}
                onChange={(event) => setModel(event.target.value)}
                placeholder="Uses a sensible default if left blank"
                className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </details>

            {testResult && (
              <p
                className={`flex items-start gap-1.5 rounded-md border p-3 text-sm ${
                  testResult.ok
                    ? 'border-success/30 bg-success/10 text-success'
                    : 'border-destructive/30 bg-destructive/10 text-destructive'
                }`}
              >
                {testResult.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <XCircle className="h-4 w-4 shrink-0" />}
                {testResult.ok ? 'Connection successful.' : testResult.detail || 'Connection failed.'}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={handleTest} disabled={!apiKey || testing}>
                {testing && <Loader2 className="h-4 w-4 animate-spin" />}
                Test Connection
              </Button>
              <Button onClick={handleSave} disabled={!apiKey || saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Save
              </Button>
              {status?.configured && (
                <Button variant="ghost" onClick={handleRemove} disabled={removing}>
                  {removing && <Loader2 className="h-4 w-4 animate-spin" />}
                  Disconnect
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
