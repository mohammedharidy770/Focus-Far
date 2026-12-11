import { webPreviewRequest } from './webPreview';

import type {
  AllowedDomainRecord,
  AppSettings,
  ApplicationGroupRecord,
  BlockedApplicationRecord,
  BlockedDomainRecord,
  CategoryRecord,
  DomainEvaluationResult,
  FocusMissionRecord,
  FocusSessionRecord,
  RuntimeProtectionState,
  ScheduleRecord,
  SessionHistoryRecord,
  StartSessionPayload,
  StartSessionResponse,
  StatisticsSummary,
} from '../types/focus';

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

async function apiJson<T>(url: string, options?: RequestInit): Promise<T> {
  // GitHub Pages is a static host: browser preview uses localStorage instead of
  // requesting an API that does not exist. Native Windows builds use Tauri commands.
  if (!isTauriDesktop()) return webPreviewRequest<T>(url, options);

  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const contentType = res.headers.get('content-type') ?? '';
  const data = contentType.includes('application/json') ? await res.json() : null;
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  if (data === null) throw new Error('The server returned a non-JSON response.');
  return data as T;
}

export const focusBridge = {
  async getRuntimeState(): Promise<RuntimeProtectionState> {
    if (isTauriDesktop()) return tauriInvoke<RuntimeProtectionState>('get_runtime_state');
    return apiJson<RuntimeProtectionState>('/api/runtime');
  },

  async startSession(payload: StartSessionPayload): Promise<StartSessionResponse> {
    if (isTauriDesktop()) return tauriInvoke<StartSessionResponse>('start_focus_session', { payload });
    return apiJson<StartSessionResponse>('/api/sessions/start', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async pauseSession(id: string): Promise<FocusSessionRecord> {
    if (isTauriDesktop()) return tauriInvoke<FocusSessionRecord>('pause_focus_session', { id });
    return apiJson<FocusSessionRecord>(`/api/sessions/${id}/pause`, { method: 'POST' });
  },

  async resumeSession(id: string): Promise<FocusSessionRecord> {
    if (isTauriDesktop()) return tauriInvoke<FocusSessionRecord>('resume_focus_session', { id });
    return apiJson<FocusSessionRecord>(`/api/sessions/${id}/resume`, { method: 'POST' });
  },

  async completeSession(id: string): Promise<void> {
    if (isTauriDesktop()) {
      await tauriInvoke('complete_focus_session', { id });
      return;
    }
    await apiJson(`/api/sessions/${id}/complete`, { method: 'POST' });
  },

  async cancelSession(id: string, recoveryCode?: string): Promise<void> {
    if (isTauriDesktop()) {
      await tauriInvoke('cancel_focus_session', { id, recoveryCode: recoveryCode ?? null });
      return;
    }
    await apiJson(`/api/sessions/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ recovery_code: recoveryCode }),
    });
  },

  async getSessionHistory(): Promise<SessionHistoryRecord[]> {
    if (isTauriDesktop()) return tauriInvoke<SessionHistoryRecord[]>('get_session_history');
    return apiJson<SessionHistoryRecord[]>('/api/sessions/history');
  },

  async getCategories(): Promise<CategoryRecord[]> {
    if (isTauriDesktop()) return tauriInvoke<CategoryRecord[]>('get_categories');
    return apiJson<CategoryRecord[]>('/api/categories');
  },

  async toggleCategory(id: string, enabled: boolean): Promise<void> {
    if (isTauriDesktop()) {
      await tauriInvoke('toggle_category', { id, enabled });
      return;
    }
    await apiJson(`/api/categories/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    });
  },

  async getBlockedDomains(): Promise<BlockedDomainRecord[]> {
    if (isTauriDesktop()) return tauriInvoke<BlockedDomainRecord[]>('get_blocked_domains');
    return apiJson<BlockedDomainRecord[]>('/api/domains');
  },

  async addBlockedDomain(payload: {
    domain: string;
    category_id: string;
    match_type: string;
    rule_scope?: string;
    group_id?: string | null;
    notes?: string;
  }): Promise<void> {
    if (isTauriDesktop()) {
      await tauriInvoke('add_blocked_domain', { payload });
      return;
    }
    await apiJson('/api/domains', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async toggleBlockedDomain(id: number, enabled: boolean): Promise<void> {
    if (isTauriDesktop()) {
      await tauriInvoke('toggle_blocked_domain', { id, enabled });
      return;
    }
    await apiJson(`/api/domains/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    });
  },

  async deleteBlockedDomain(id: number): Promise<void> {
    if (isTauriDesktop()) {
      await tauriInvoke('delete_blocked_domain', { id });
      return;
    }
    await apiJson(`/api/domains/${id}`, { method: 'DELETE' });
  },

  async importDomains(domains: Array<string | { domain: string; category_id?: string; match_type?: string }>): Promise<{ added: number }> {
    if (isTauriDesktop()) return tauriInvoke<{ added: number }>('import_blocked_domains', { domains });
    return apiJson<{ added: number }>('/api/domains/import', {
      method: 'POST',
      body: JSON.stringify({ domains }),
    });
  },

  async getAllowlist(): Promise<AllowedDomainRecord[]> {
    if (isTauriDesktop()) return tauriInvoke<AllowedDomainRecord[]>('get_allowed_domains');
    return apiJson<AllowedDomainRecord[]>('/api/allowlist');
  },

  async addAllowlistDomain(domain: string, notes: string): Promise<void> {
    if (isTauriDesktop()) {
      await tauriInvoke('add_allowed_domain', { domain, notes });
      return;
    }
    await apiJson('/api/allowlist', {
      method: 'POST',
      body: JSON.stringify({ domain, notes }),
    });
  },

  async deleteAllowlistDomain(id: number): Promise<void> {
    if (isTauriDesktop()) {
      await tauriInvoke('delete_allowed_domain', { id });
      return;
    }
    await apiJson(`/api/allowlist/${id}`, { method: 'DELETE' });
  },

  async evaluateDomain(domain: string, recordEvent = false, browser = 'DNS Resolver Test'): Promise<DomainEvaluationResult> {
    if (isTauriDesktop()) {
      return tauriInvoke<DomainEvaluationResult>('evaluate_domain_rule', { domain, recordEvent, browser });
    }
    return apiJson<DomainEvaluationResult>('/api/domains/evaluate', {
      method: 'POST',
      body: JSON.stringify({ domain, record_event: recordEvent, browser }),
    });
  },

  async getDohDiagnostics(): Promise<import('../types/focus').DohDiagnosticsResult> {
    if (isTauriDesktop()) {
      return tauriInvoke<import('../types/focus').DohDiagnosticsResult>('check_doh_status');
    }
    return apiJson<import('../types/focus').DohDiagnosticsResult>('/api/diagnostics/doh');
  },

  async getAppGroups(): Promise<ApplicationGroupRecord[]> {
    if (isTauriDesktop()) return tauriInvoke<ApplicationGroupRecord[]>('get_app_groups');
    return apiJson<ApplicationGroupRecord[]>('/api/app-groups');
  },

  async getApplications(): Promise<BlockedApplicationRecord[]> {
    if (isTauriDesktop()) return tauriInvoke<BlockedApplicationRecord[]>('get_blocked_applications');
    return apiJson<BlockedApplicationRecord[]>('/api/applications');
  },

  async addApplication(payload: {
    name: string;
    executable: string;
    install_path?: string;
    category?: string;
    group_id?: string | null;
  }): Promise<void> {
    if (isTauriDesktop()) {
      await tauriInvoke('add_blocked_application', { payload });
      return;
    }
    await apiJson('/api/applications', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async updateApplication(id: number, patch: { enabled?: boolean; group_id?: string | null }): Promise<void> {
    if (isTauriDesktop()) {
      await tauriInvoke('update_blocked_application', { id, patch });
      return;
    }
    await apiJson(`/api/applications/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  async deleteApplication(id: number): Promise<void> {
    if (isTauriDesktop()) {
      await tauriInvoke('delete_blocked_application', { id });
      return;
    }
    await apiJson(`/api/applications/${id}`, { method: 'DELETE' });
  },

  async testApplicationBlock(executable: string): Promise<{ blocked: boolean; reason: string }> {
    if (isTauriDesktop()) return tauriInvoke('test_application_block', { executable });
    return apiJson('/api/applications/test-block', {
      method: 'POST',
      body: JSON.stringify({ executable }),
    });
  },

  async getSchedules(): Promise<ScheduleRecord[]> {
    if (isTauriDesktop()) return tauriInvoke<ScheduleRecord[]>('get_schedules');
    return apiJson<ScheduleRecord[]>('/api/schedules');
  },

  async createSchedule(payload: {
    name: string;
    recurrence: string;
    days: number[];
    start_time: string;
    end_time: string;
    strict_mode: boolean;
    group_id: string | null;
  }): Promise<void> {
    if (isTauriDesktop()) {
      await tauriInvoke('create_schedule', { payload });
      return;
    }
    await apiJson('/api/schedules', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async toggleSchedule(id: string, enabled: boolean): Promise<void> {
    if (isTauriDesktop()) {
      await tauriInvoke('toggle_schedule', { id, enabled });
      return;
    }
    await apiJson(`/api/schedules/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    });
  },

  async deleteSchedule(id: string): Promise<void> {
    if (isTauriDesktop()) {
      await tauriInvoke('delete_schedule', { id });
      return;
    }
    await apiJson(`/api/schedules/${id}`, { method: 'DELETE' });
  },

  async getStatistics(): Promise<StatisticsSummary> {
    if (isTauriDesktop()) return tauriInvoke<StatisticsSummary>('get_statistics');
    return apiJson<StatisticsSummary>('/api/statistics');
  },

  async getSettings(): Promise<AppSettings> {
    if (isTauriDesktop()) return tauriInvoke<AppSettings>('get_settings');
    return apiJson<AppSettings>('/api/settings');
  },

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    if (isTauriDesktop()) return tauriInvoke<AppSettings>('update_settings', { patch });
    return apiJson<AppSettings>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  async exportBackup(): Promise<unknown> {
    if (isTauriDesktop()) return tauriInvoke('export_database_backup');
    return apiJson('/api/database/backup');
  },

  async restoreBackup(payload: unknown): Promise<void> {
    if (isTauriDesktop()) {
      await tauriInvoke('restore_database_backup', { payload });
      return;
    }
    await apiJson('/api/database/restore', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async getMissions(): Promise<FocusMissionRecord[]> {
    if (isTauriDesktop()) return tauriInvoke<FocusMissionRecord[]>('get_missions').catch(() => []);
    return apiJson<FocusMissionRecord[]>('/api/missions');
  },

  async createMission(payload: { title: string; target_minutes: number; xp_reward?: number }): Promise<void> {
    if (isTauriDesktop()) {
      await tauriInvoke('create_mission', { payload }).catch(() => undefined);
      return;
    }
    await apiJson('/api/missions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async toggleMission(id: string, completed: boolean): Promise<void> {
    if (isTauriDesktop()) {
      await tauriInvoke('toggle_mission', { id, completed }).catch(() => undefined);
      return;
    }
    await apiJson(`/api/missions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ completed }),
    });
  },

  async deleteMission(id: string): Promise<void> {
    if (isTauriDesktop()) {
      await tauriInvoke('delete_mission', { id }).catch(() => undefined);
      return;
    }
    await apiJson(`/api/missions/${id}`, { method: 'DELETE' });
  },
};
