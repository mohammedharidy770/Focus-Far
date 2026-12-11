import type {
  AllowedDomainRecord, AppSettings, ApplicationGroupRecord, BlockedApplicationRecord,
  BlockedDomainRecord, CategoryRecord, DohDiagnosticsResult, DomainEvaluationResult,
  FocusMissionRecord, FocusSessionRecord, RuntimeProtectionState, ScheduleRecord,
  SessionHistoryRecord, StartSessionPayload, StartSessionResponse, StatisticsSummary,
} from '../types/focus';

type PreviewState = {
  settings: AppSettings;
  categories: CategoryRecord[];
  domains: BlockedDomainRecord[];
  allowlist: AllowedDomainRecord[];
  groups: ApplicationGroupRecord[];
  applications: BlockedApplicationRecord[];
  schedules: ScheduleRecord[];
  missions: FocusMissionRecord[];
  activeSession: FocusSessionRecord | null;
  history: SessionHistoryRecord[];
  events: StatisticsSummary['recent_events'];
  nextDomainId: number;
  nextAllowId: number;
  nextAppId: number;
};

const KEY = 'focus-far-web-preview-v1';
const now = () => new Date().toISOString();
const defaultSettings: AppSettings = {
  language: 'en', numeral_system: 'en', render_quality: 'auto', island_lighting: 'auto',
  notifications_enabled: true, sound_alerts_enabled: true, ambient_sound: 'off',
  ambient_volume: 0.35, daily_goal_minutes: 120, block_short_form_feeds: true,
  youtube_edu_mode: false, block_doh_endpoints: true, launch_on_startup: false,
  minimize_to_tray: true, dns_proxy_port: 53, ipv6_blocking: true,
  flush_dns_on_start: true, process_poll_interval_ms: 1500, strict_prevent_close: true,
  backup_dns_primary: '1.1.1.1', backup_dns_secondary: '8.8.8.8',
};

function createInitialState(): PreviewState {
  const stamp = now();
  const categories: CategoryRecord[] = [
    ['social','Social Media','وسائل التواصل الاجتماعي','Social networks and feeds'],
    ['video','Video Platforms','منصات الفيديو','Video streaming platforms'],
    ['gaming','Gaming Websites','مواقع الألعاب','Game stores and portals'],
    ['adult','Adult Content','المحتوى غير اللائق','Restricted content'],
    ['entertainment','Entertainment','الترفيه','Entertainment websites'],
    ['custom','Custom Websites','مواقع مخصصة','Custom domain rules'],
  ].map(([id,name,name_ar,description], i) => ({id,name,name_ar,description,enabled:true,sort_order:i+1}));
  const seedDomains: Array<[string,string,string]> = [
    ['youtube.com','video','YouTube'],['youtu.be','video','YouTube short links'],
    ['facebook.com','social','Facebook'],['instagram.com','social','Instagram'],
    ['tiktok.com','social','TikTok'],['x.com','social','X'],
    ['reddit.com','social','Reddit'],['twitch.tv','gaming','Twitch'],
    ['netflix.com','entertainment','Netflix'],
  ];
  const domains = seedDomains.map(([domain,category_id,notes],i): BlockedDomainRecord => ({
    id:i+1,domain,category_id,match_type:'subdomain',enabled:true,rule_scope:'persistent',
    group_id:null,notes,created_at:stamp,
  }));
  const seedAllowed: Array<[string,string]> = [
    ['google.com','Search engine'],['scholar.google.com','Academic research'],
    ['wikipedia.org','Reference'],['khanacademy.org','Education'],
    ['github.com','Development'],['stackoverflow.com','Developer Q&A'],
    ['whatsapp.com','Kept accessible'],['web.whatsapp.com','Kept accessible'],
  ];
  const allowlist = seedAllowed.map(([domain,notes],i): AllowedDomainRecord => ({
    id:i+1,domain,notes,enabled:true,created_at:stamp,
  }));
  const groups: ApplicationGroupRecord[] = [
    ['study_mode','Study Mode','وضع الدراسة','Study distractions'],
    ['deep_work','Deep Work','العمل العميق','Maximum distraction reduction'],
    ['no_social','No Social Media','حظر التواصل الاجتماعي','Social apps'],
    ['no_entertainment','No Entertainment','حظر الترفيه','Entertainment apps'],
    ['custom_mode','Custom Mode','وضع مخصص','Custom rules'],
  ].map(([id,name,name_ar,description]) => ({id,name,name_ar,description,is_predefined:true,enabled:true}));
  const applications: BlockedApplicationRecord[] = [
    ['GameLoop','GameLoop.exe','Gaming'],['Discord','Discord.exe','Communication'],
    ['Steam','steam.exe','Gaming'],
  ].map(([name,executable,category],i) => ({
    id:i+1,name,executable,install_path:'',category,group_id:'study_mode',
    enabled:true,is_custom:false,created_at:stamp,
  }));
  return {
    settings:{...defaultSettings},categories,domains,allowlist,groups,applications,
    schedules:[],missions:[
      {id:'mission-first',title:'Complete a focus session',xp_reward:50,target_minutes:45,completed:false,completed_at:null,created_at:stamp},
    ],
    activeSession:null,history:[],events:[],nextDomainId:domains.length+1,
    nextAllowId:allowlist.length+1,nextAppId:applications.length+1,
  };
}

let memoryState: PreviewState | null = null;
function readState(): PreviewState {
  if (typeof window === 'undefined') return memoryState ?? (memoryState=createInitialState());
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as PreviewState;
  } catch { /* use an in-memory preview if storage is unavailable */ }
  const state = createInitialState();
  memoryState = state;
  writeState(state);
  return state;
}
function writeState(state: PreviewState): void {
  memoryState = state;
  try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage can be disabled */ }
}
function parseBody(options?: RequestInit): Record<string, any> {
  if (!options?.body || typeof options.body !== 'string') return {};
  try { return JSON.parse(options.body) as Record<string, any>; } catch { return {}; }
}
function sessionSnapshot(session: FocusSessionRecord): FocusSessionRecord {
  if (session.status !== 'active' || !session.ends_at) return session;
  const remaining = Math.max(0, Math.ceil((Date.parse(session.ends_at)-Date.now())/1000));
  return {...session,remaining_seconds:remaining,phase_remaining_seconds:remaining};
}
function statistics(s: PreviewState): StatisticsSummary {
  const completed = s.history.filter(h=>h.status==='completed');
  const today = new Date().toISOString().slice(0,10);
  const todayMinutes = completed.filter(h=>h.ended_at.slice(0,10)===today).reduce((n,h)=>n+h.actual_minutes,0);
  const total = completed.reduce((n,h)=>n+h.actual_minutes,0);
  const days = Array.from({length:7},(_,i)=>{
    const d=new Date(); d.setDate(d.getDate()-(6-i));
    const date=d.toISOString().slice(0,10);
    return {date,minutes:completed.filter(h=>h.ended_at.slice(0,10)===date).reduce((n,h)=>n+h.actual_minutes,0),attempts:0};
  });
  const xp = completed.length*50+s.missions.filter(m=>m.completed).reduce((n,m)=>n+m.xp_reward,0);
  return {
    total_focus_hours:Math.floor(total/60),total_focus_minutes:total,today_focus_minutes:todayMinutes,
    weekly_focus_minutes:days.reduce((n,d)=>n+d.minutes,0),daily_goal_minutes:s.settings.daily_goal_minutes,
    completed_sessions:completed.length,interrupted_sessions:s.history.filter(h=>h.status==='interrupted').length,
    blocked_attempts:0,focus_streak_days:0,xp_points:xp,rank_key:xp>=1000?'elite':xp>=300?'operator':'recruit',
    daily_series:days,top_blocked_websites:[],top_blocked_apps:[],recent_events:s.events.slice(-10).reverse(),
  };
}
function runtime(s: PreviewState): RuntimeProtectionState {
  const active = s.activeSession ? sessionSnapshot(s.activeSession) : null;
  const stats = statistics(s);
  return {
    runtime:'web_engine_preview',is_admin:false,protection_active:false,dns_proxy_running:false,
    process_guard_running:false,original_dns_backed_up:false,active_session:active,
    active_schedule:active?.schedule_id ? s.schedules.find(x=>x.id===active.schedule_id) ?? null : null,
    blocked_websites_count:s.domains.filter(x=>x.enabled).length,
    blocked_apps_count:s.applications.filter(x=>x.enabled).length,
    today_focus_minutes:stats.today_focus_minutes,total_focus_minutes:stats.total_focus_minutes,
    daily_goal_minutes:s.settings.daily_goal_minutes,focus_streak_days:stats.focus_streak_days,
    completed_sessions_count:stats.completed_sessions,xp_points:stats.xp_points,rank_key:stats.rank_key,
  };
}
function finishSession(s: PreviewState, id: string): void {
  const current=s.activeSession;
  if (!current || current.id!==id) return;
  const ended=now();
  const actual=Math.max(0,Math.floor((Date.parse(ended)-Date.parse(current.started_at ?? ended))/60000));
  s.history.unshift({
    id:current.id,session_name:current.name,planned_minutes:current.duration_minutes,
    actual_minutes:actual,status:'completed',strict_mode:current.strict_mode,blocked_attempts:0,
    started_at:current.started_at ?? ended,ended_at:ended,
  });
  s.activeSession=null;
}
function json<T>(value:T):T { return value; }

export async function webPreviewRequest<T>(url: string, options?: RequestInit): Promise<T> {
  const s=readState();
  const method=(options?.method ?? 'GET').toUpperCase();
  const path=new URL(url,window.location.origin).pathname.replace(/\\/$/,'');
  const body=parseBody(options);
  const parts=path.split('/').filter(Boolean);
  const id=parts[2] ?? '';
  const stamp=now();
  const active=s.activeSession ? sessionSnapshot(s.activeSession) : null;

  if (method==='GET' && path==='/api/runtime') return json(runtime(s) as T);
  if (method==='GET' && path==='/api/settings') return json(s.settings as T);
  if (method==='PATCH' && path==='/api/settings') {
    s.settings={...s.settings,...body}; writeState(s); return json(s.settings as T);
  }
  if (method==='GET' && path==='/api/categories') return json(s.categories as T);
  if (method==='PATCH' && parts[1]==='categories') {
    const row=s.categories.find(x=>x.id===id); if(row) row.enabled=Boolean(body.enabled);
    writeState(s); return json({ok:true} as T);
  }
  if (method==='GET' && path==='/api/domains') return json([...s.domains].reverse() as T);
  if (method==='POST' && path==='/api/domains') {
    const domain=String(body.domain??'').trim().toLowerCase().replace(/^https?:\\/\\//,'').replace(/\\/$/,'');
    if(!domain || !domain.includes('.')) throw new Error('Enter a valid domain name.');
    if(s.domains.some(x=>x.domain===domain)) throw new Error('This domain is already in the blocklist.');
    s.domains.push({id:s.nextDomainId++,domain,category_id:body.category_id??'custom',match_type:body.match_type??'subdomain',enabled:true,rule_scope:body.rule_scope??'persistent',group_id:body.group_id??null,notes:body.notes??'',created_at:stamp});
    writeState(s); return json({ok:true,domain} as T);
  }
  if (method==='POST' && path==='/api/domains/import') {
    let added=0;
    for(const item of (Array.isArray(body.domains)?body.domains:[])) {
      const domain=String(item?.domain??item).trim().toLowerCase();
      if(domain.includes('.')&&!s.domains.some(x=>x.domain===domain)) {
        s.domains.push({id:s.nextDomainId++,domain,category_id:item?.category_id??'custom',match_type:item?.match_type??'subdomain',enabled:true,rule_scope:'persistent',group_id:null,notes:'Imported rule',created_at:stamp}); added++;
      }
    }
    writeState(s); return json({added} as T);
  }
  if (parts[1]==='domains' && parts[2] && method==='PATCH') {
    const row=s.domains.find(x=>x.id===Number(id)); if(row) row.enabled=Boolean(body.enabled);
    writeState(s); return json({ok:true} as T);
  }
  if (parts[1]==='domains' && parts[2] && method==='DELETE') {
    s.domains=s.domains.filter(x=>x.id!==Number(id)); writeState(s); return json({ok:true} as T);
  }
  if (method==='GET' && path==='/api/allowlist') return json(s.allowlist as T);
  if (method==='POST' && path==='/api/allowlist') {
    const domain=String(body.domain??'').trim().toLowerCase();
    if(!domain.includes('.')) throw new Error('Enter a valid domain name.');
    if(s.allowlist.some(x=>x.domain===domain)) throw new Error('This domain is already allowed.');
    s.allowlist.push({id:s.nextAllowId++,domain,notes:String(body.notes??''),enabled:true,created_at:stamp});
    writeState(s); return json({ok:true} as T);
  }
  if (parts[1]==='allowlist' && parts[2] && method==='DELETE') {
    s.allowlist=s.allowlist.filter(x=>x.id!==Number(id)); writeState(s); return json({ok:true} as T);
  }
  if (method==='GET' && path==='/api/app-groups') return json(s.groups as T);
  if (method==='GET' && path==='/api/applications') return json(s.applications as T);
  if (method==='POST' && path==='/api/applications/test-block') return json({blocked:false,reason:'Browser preview only. Windows process blocking is available in the installed desktop app.'} as T);
  if (method==='POST' && path==='/api/applications') {
    const executable=String(body.executable??'').trim();
    if(!String(body.name??'').trim()||!executable.toLowerCase().endsWith('.exe')) throw new Error('Enter an application name and .exe filename.');
    if(s.applications.some(x=>x.executable.toLowerCase()===executable.toLowerCase())) throw new Error('Application already exists.');
    s.applications.push({id:s.nextAppId++,name:String(body.name),executable,install_path:String(body.install_path??''),category:String(body.category??'Custom'),group_id:body.group_id??null,enabled:true,is_custom:true,created_at:stamp});
    writeState(s); return json({ok:true} as T);
  }
  if (parts[1]==='applications' && parts[2] && method==='PATCH') {
    const row=s.applications.find(x=>x.id===Number(id)); if(row) Object.assign(row,body);
    writeState(s); return json({ok:true} as T);
  }
  if (parts[1]==='applications' && parts[2] && method==='DELETE') {
    s.applications=s.applications.filter(x=>x.id!==Number(id)); writeState(s); return json({ok:true} as T);
  }
  if (method==='GET' && path==='/api/schedules') return json(s.schedules as T);
  if (method==='POST' && path==='/api/schedules') {
    const start=String(body.start_time??'09:00'), end=String(body.end_time??'10:00');
    if(!String(body.name??'').trim()||!/^([01]\\d|2[0-3]):[0-5]\\d$/.test(start)||!/^([01]\\d|2[0-3]):[0-5]\\d$/.test(end)||start>=end) throw new Error('Enter a valid schedule and time range.');
    s.schedules.push({id:`sch_${Date.now().toString(36)}`,name:String(body.name),recurrence:body.recurrence??'daily',days:Array.isArray(body.days)?body.days:[1,2,3,4,5],start_time:start,end_time:end,strict_mode:Boolean(body.strict_mode),group_id:body.group_id??null,enabled:true,last_triggered_date:null,created_at:stamp});
    writeState(s); return json({ok:true} as T);
  }
  if (parts[1]==='schedules' && parts[2] && method==='PATCH') {
    const row=s.schedules.find(x=>x.id===id); if(row) row.enabled=Boolean(body.enabled);
    writeState(s); return json({ok:true} as T);
  }
  if (parts[1]==='schedules' && parts[2] && method==='DELETE') {
    s.schedules=s.schedules.filter(x=>x.id!==id); writeState(s); return json({ok:true} as T);
  }
  if (method==='GET' && path==='/api/missions') return json(s.missions as T);
  if (method==='POST' && path==='/api/missions') {
    const title=String(body.title??'').trim(); if(!title) throw new Error('Mission title is required.');
    s.missions.push({id:`mis_${Date.now().toString(36)}`,title,target_minutes:Number(body.target_minutes??45),xp_reward:Number(body.xp_reward??60),completed:false,completed_at:null,created_at:stamp});
    writeState(s); return json({ok:true} as T);
  }
  if (parts[1]==='missions' && parts[2] && method==='PATCH') {
    const row=s.missions.find(x=>x.id===id); if(row) {row.completed=Boolean(body.completed);row.completed_at=row.completed?stamp:null;}
    writeState(s); return json({ok:true} as T);
  }
  if (parts[1]==='missions' && parts[2] && method==='DELETE') {
    s.missions=s.missions.filter(x=>x.id!==id); writeState(s); return json({ok:true} as T);
  }
  if (method==='GET' && path==='/api/statistics') return json(statistics(s) as T);
  if (method==='GET' && path==='/api/sessions/history') return json(s.history as T);
  if (method==='POST' && path==='/api/sessions/start') {
    if(s.activeSession) throw new Error('A focus session is already active.');
    const p=body as unknown as StartSessionPayload;
    const duration=Math.max(1,Math.min(720,Number(p.duration_minutes)||45));
    const started=now();
    const session:FocusSessionRecord={
      id:`ses_${Date.now().toString(36)}`,name:String(p.name||'Focus session'),mode:p.mode??'standard',
      duration_minutes:duration,remaining_seconds:duration*60,phase_remaining_seconds:duration*60,
      pomodoro_work_minutes:p.pomodoro_work_minutes??25,pomodoro_break_minutes:p.pomodoro_break_minutes??5,
      pomodoro_cycles:p.pomodoro_cycles??1,current_cycle:1,pomodoro_phase:'focus',phase_ends_at:null,
      status:'active',strict_mode:Boolean(p.strict_mode),allow_pause:Boolean(p.allow_pause),
      group_id:p.group_id??null,mission_id:p.mission_id??null,blocked_domains:p.blocked_domains??[],
      blocked_apps:p.blocked_apps??[],allowed_domains:p.allowed_domains??[],started_at:started,
      paused_at:null,ends_at:new Date(Date.now()+duration*60000).toISOString(),completed_at:null,
      schedule_id:p.schedule_id??null,created_at:started,
    };
    s.activeSession=session; writeState(s); return json({session,recovery_code:null} as StartSessionResponse as T);
  }
  if (parts[1]==='sessions' && parts[2] && parts[3]==='pause' && method==='POST') {
    if(!active||!active.allow_pause) throw new Error('Pause is disabled for this session.');
    s.activeSession={...active,status:'paused',remaining_seconds:active.remaining_seconds,paused_at:stamp,ends_at:null};writeState(s);return json(s.activeSession as T);
  }
  if (parts[1]==='sessions' && parts[2] && parts[3]==='resume' && method==='POST') {
    if(!active||active.status!=='paused') throw new Error('No paused session to resume.');
    s.activeSession={...active,status:'active',paused_at:null,ends_at:new Date(Date.now()+active.remaining_seconds*1000).toISOString()};writeState(s);return json(s.activeSession as T);
  }
  if (parts[1]==='sessions' && parts[2] && parts[3]==='complete' && method==='POST') {
    finishSession(s,id);writeState(s);return json({ok:true} as T);
  }
  if (parts[1]==='sessions' && parts[2] && parts[3]==='cancel' && method==='POST') {
    s.activeSession=null;writeState(s);return json({ok:true} as T);
  }
  if (method==='POST' && path==='/api/domains/evaluate') {
    const domain=String(body.domain??'').toLowerCase().replace(/^www\\./,'');
    const allowed=s.allowlist.some(x=>x.enabled&&(domain===x.domain||domain.endsWith('.'+x.domain)));
    const blocked=s.domains.some(x=>x.enabled&&(domain===x.domain||domain.endsWith('.'+x.domain)));
    return json({
      domain,decision:'PASSTHROUGH',matched_rule:allowed?'Allowlist':blocked?'Preview rule':'None',
      reason:'Browser preview does not apply DNS or operating-system blocking. Use the installed Windows app for enforcement.',
      ipv4_response:'UNCHANGED',ipv6_response:'UNCHANGED',dns_caveats:['Preview only; no network traffic is blocked.'],
    } as DomainEvaluationResult as T);
  }
  if (method==='GET' && path==='/api/diagnostics/doh') {
    const result:DohDiagnosticsResult={checked_at:stamp,os_dns_servers:[],block_doh_endpoints_enabled:false,doh_sinkhole_domains:[],overall_status:'advisory',browsers:[],hardening_commands:[]};
    return json(result as T);
  }
  if (method==='GET' && path==='/api/database/backup') return json(s as T);
  if (method==='POST' && path==='/api/database/restore') {
    const incoming=(body as any).settings?body as unknown as PreviewState:(body as any).payload as PreviewState;
    if(!incoming?.settings||!incoming?.domains) throw new Error('Invalid Focus Far preview backup.');
    writeState(incoming);return json({ok:true} as T);
  }
  throw new Error(`Unsupported preview operation: ${method} ${path}`);
}
