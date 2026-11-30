import React, { useEffect, useState } from 'react';
import { ArrowUpRight, Check, Copy } from 'lucide-react';
import { DOC_LANGUAGES, DocLanguage, integrationSnippet } from './integrationSnippets';
import { usePlanLimits } from '../../hooks/usePlanLimits';
import { describeReason } from '../../utils/protection';

interface DocsViewProps {
  onNavigate: (view: 'keys' | 'policies' | 'landing') => void;
}

const API_BASE = (import.meta.env.VITE_BASE_URL || '').trim().replace(/\/$/, '') || window.location.origin;

/** Reason codes the check API returns today, with their HTTP status. */
const REASON_ROWS: [string, string][] = [
  ['RATE_LIMIT_EXCEEDED', '429'],
  ['SENSITIVE_ROUTE_GUARD', '429'],
  ['OVERRIDE_DENY', '429'],
  ['OVERRIDE_ALLOW', '200'],
  ['POLICY_CREATED', '200 / 429'],
  ['POLICY_LIMIT_REACHED', '403'],
  ['POLICY_CREATION_THROTTLED', '429'],
  ['API_KEY_SCOPE', '403'],
  ['TEMPORARY_BAN', '429'],
  ['CREDENTIAL_STUFFING', '429'],
  ['ENUMERATION_SUSPECTED', '429'],
  ['RED_ZONE', '429 / 200'],
  ['TRAFFIC_ANOMALY', '200 / 429'],
  ['LOAD_SHED', '200 / 429'],
  ['QUOTA_DAILY_EXCEEDED', '403'],
  ['QUOTA_LIFETIME_EXCEEDED', '403'],
  ['CALLER_IP_NOT_ALLOWED', '403'],
  ['API_KEY_MISSING', '401'],
  ['API_KEY_INVALID', '401'],
  ['INVALID_REQUEST', '400'],
  ['POLICY_AMBIGUOUS', '400'],
  ['POLICY_NOT_FOUND', '404'],
  ['SERVICE_DEGRADED_FAIL_OPEN', '200'],
  ['SERVICE_UNAVAILABLE_FAIL_CLOSED', '429'],
  ['INTERNAL_ERROR', '5xx'],
];

const TOC = [
  { id: 'overview', label: 'Overview' },
  { id: 'why', label: 'Why use Limitzz' },
  { id: 'quickstart', label: 'Quickstart' },
  { id: 'api-keys', label: 'API keys' },
  { id: 'policies', label: 'Policies' },
  { id: 'check-api', label: 'The check API' },
  { id: 'feedback', label: 'Report outcomes' },
  { id: 'integrations', label: 'Integrations' },
  { id: 'limits', label: 'Plans & limits' },
  { id: 'practices', label: 'Best practices' },
];

/* ---------- Building blocks ---------- */

const CodeBlock: React.FC<{ code: string; label?: string }> = ({ code, label }) => {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="relative border border-white/[0.1] bg-[#060505] shadow-[inset_3px_0_0_0_#ef233c]">
      <div className="flex items-center justify-between px-4 py-2 border-b border-white/[0.08]">
        <span className="field-label">{label ?? 'Example'}</span>
        <button onClick={copy} className="flex items-center gap-1.5 text-[11px] font-mono text-[#8f8a85] hover:text-[#f2efe9] transition-colors">
          {copied ? <Check className="w-3.5 h-3.5 text-[#4edea3]" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 text-[12.5px] leading-relaxed font-mono">
        <code>
          {code.replace(/\n$/, '').split('\n').map((line, i) => {
            const t = line.trim();
            const isComment = t.startsWith('//') || (t.startsWith('#') && !t.startsWith('#!')) || t.startsWith('*') || t.startsWith('/*');
            return (
              <span key={i} className={`block ${isComment ? 'text-[#77716c]' : 'text-[#e5e1e4]'}`}>
                {line || ' '}
              </span>
            );
          })}
        </code>
      </pre>
    </div>
  );
};

const DocSection: React.FC<{ id: string; index: string; title: string; jp?: string; children: React.ReactNode }> = ({
  id,
  index,
  title,
  jp,
  children,
}) => (
  <section id={id} className="scroll-mt-24 py-12 border-t border-white/[0.1] first:border-t-0 first:pt-0">
    <header className="flex items-baseline gap-4 mb-6">
      <span className="font-mono text-sm text-[#ef233c]">§{index}</span>
      <h2 className="font-[family-name:var(--font-display)] uppercase text-2xl sm:text-3xl font-bold tracking-tight text-[#f2efe9]">{title}</h2>
      {jp && <span aria-hidden className="ml-auto font-[family-name:var(--font-jp)] text-xl text-[#ef233c]/60">{jp}</span>}
    </header>
    <div className="flex flex-col gap-5 text-[15px] leading-relaxed text-[#b5afa9]">{children}</div>
  </section>
);

const Table: React.FC<{ head: string[]; rows: React.ReactNode[][] }> = ({ head, rows }) => (
  <div className="overflow-x-auto border border-white/[0.1]">
    <table className="w-full text-left text-[13px] border-collapse">
      <thead>
        <tr className="border-b border-white/[0.1]">
          {head.map(h => (
            <th key={h} className="field-label font-normal px-4 py-2.5 whitespace-nowrap">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="border-b border-white/[0.06] last:border-b-0 align-top">
            {r.map((c, j) => (
              <td key={j} className={`px-4 py-3 ${j === 0 ? 'text-[#f2efe9] whitespace-nowrap' : 'text-[#b5afa9]'}`}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const C: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <code className="font-mono text-[0.85em] text-[#ff5a36] bg-white/[0.04] px-1 py-px">{children}</code>
);

const Callout: React.FC<{ tone?: 'note' | 'warn'; children: React.ReactNode }> = ({ tone = 'note', children }) => (
  <div className={`border-l-2 px-4 py-3 text-sm ${tone === 'warn' ? 'border-[#ff5a36] bg-[#ff5a36]/[0.06]' : 'border-white/30 bg-white/[0.03]'} text-[#c9c4bd]`}>
    {children}
  </div>
);

/* ---------- Page ---------- */

export const DocsView: React.FC<DocsViewProps> = ({ onNavigate }) => {
  const limits = usePlanLimits();
  const n = (v: number) => v.toLocaleString('en-US');
  const [lang, setLang] = useState<DocLanguage>('node');
  const [active, setActive] = useState<string>(TOC[0].id);

  // Highlight the last section whose heading has scrolled past the header. Short sections at the end
  // can never reach that line, so at the bottom of the page the last section wins.
  useEffect(() => {
    const sections = TOC.map(t => document.getElementById(t.id)).filter(Boolean) as HTMLElement[];
    if (sections.length === 0) return;
    let frame = 0;

    const update = () => {
      frame = 0;
      const doc = document.documentElement;
      const atBottom = window.innerHeight + window.scrollY >= doc.scrollHeight - 2;
      if (atBottom) {
        setActive(sections[sections.length - 1].id);
        return;
      }
      const line = 120; // just below the sticky header
      let current = sections[0];
      for (const section of sections) {
        if (section.getBoundingClientRect().top <= line) current = section;
        else break;
      }
      setActive(current.id);
    };

    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const currentLang = DOC_LANGUAGES.find(l => l.id === lang)!;

  return (
    <div className="w-full max-w-site mx-auto px-4 sm:px-6 lg:px-8 py-12">
      {/* Page head */}
      <header className="grid grid-cols-1 md:grid-cols-[120px_1fr_auto] gap-x-6 gap-y-3 items-end border-b border-white/[0.12] pb-6">
        <div className="font-mono text-[11px] leading-tight text-[#77716c] uppercase tracking-[0.18em]">
          <span className="inline md:block text-[#ef233c] text-sm tracking-normal mr-2 md:mr-0">§D</span>
          Documentation
        </div>
        <div>
          <h1 className="font-[family-name:var(--font-display)] uppercase text-4xl sm:text-5xl leading-[0.95] font-bold tracking-tight text-[#f2efe9]">
            Using Limitzz
          </h1>
          <p className="mt-3 text-[15px] text-[#8f8a85] max-w-2xl">
            Everything you need to put Limitzz in front of your API and shut out abuse: keys, policies, the check call, and copy-paste examples.
          </p>
        </div>
        <span aria-hidden className="hidden md:block font-[family-name:var(--font-jp)] font-black text-4xl leading-none text-[#ef233c]">
          手引
        </span>
      </header>

      <div className="mt-10 grid grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[200px_minmax(0,1fr)_360px] gap-12">
        {/* TOC */}
        <nav className="hidden lg:block">
          <ol className="sticky top-24 flex flex-col border-l border-white/[0.1]">
            {TOC.map((t, i) => (
              <li key={t.id}>
                <button
                  onClick={() => jump(t.id)}
                  className={`w-full text-left -ml-px pl-4 py-1.5 border-l-2 text-sm transition-colors ${
                    active === t.id ? 'border-[#ef233c] text-[#f2efe9]' : 'border-transparent text-[#77716c] hover:text-[#e5e1e4]'
                  }`}
                >
                  <span className="font-mono text-[10px] mr-2 text-[#5f5a56]">{String(i + 1).padStart(2, '0')}</span>
                  {t.label}
                </button>
              </li>
            ))}
          </ol>
        </nav>

        {/* Mobile TOC */}
        <div className="lg:hidden -mt-4 flex gap-2 overflow-x-auto pb-2">
          {TOC.map(t => (
            <button
              key={t.id}
              onClick={() => jump(t.id)}
              className="shrink-0 px-3 py-1.5 border border-white/[0.12] text-xs font-mono text-[#8f8a85] whitespace-nowrap"
            >
              {t.label}
            </button>
          ))}
        </div>

        <article className="min-w-0 max-w-4xl">
          {/* 01 Overview */}
          <DocSection id="overview" index="01" title="Overview" jp="概要">
            <p>
              Limitzz is a security layer for your API. It stands between your clients and your endpoints and turns away traffic
              that would hurt you: floods, brute-force attempts, scrapers and quota abuse. For every request your API receives,
              your backend asks Limitzz first. If the answer is yes, you continue as normal. If it’s no, you reply with{' '}
              <C>429 Too Many Requests</C> and the client is told when to come back.
            </p>
            <CodeBlock
              label="The whole integration"
              code={`client ──▶ your API ──▶ POST /v1/check ──▶ 200 → handle the request
                                         └──▶ 429 → reply "Too many requests"`}
            />
            <p>
              You describe the rules (how many requests, per what, over what time) as <strong className="text-[#f2efe9]">policies</strong> in the
              dashboard. Your backend authenticates with an <strong className="text-[#f2efe9]">API key</strong>. That’s all of it.
            </p>
          </DocSection>

          {/* 02 Why */}
          <DocSection id="why" index="02" title="Why use Limitzz" jp="理由">
            <Table
              head={['Problem', 'What Limitzz gives you']}
              rows={[
                ['Abuse and floods', 'Scripts, scrapers and runaway clients are cut off before they cost you compute, database load or money.'],
                ['Noisy neighbours', 'Count per user or per API key so one heavy customer can’t degrade the service for everyone else.'],
                ['Brute force', 'Tight per-IP limits on login, OTP and password-reset routes make guessing impractical.'],
                ['Plans and tiers', 'Hourly or daily quotas that reset on the clock, the basis for free/pro/enterprise usage tiers.'],
                ['Duplicated effort', 'No limiter code to write, test and keep consistent across services and languages.'],
                ['Slow changes', 'Change a limit in the dashboard and it applies to the next request. No redeploy.'],
              ]}
            />
            <p>
              Rate limits and quotas are the first line of defense. Bot detection, client fingerprinting and anomaly detection are on
              the roadmap and will plug into the same check call, so integrating now doesn’t mean integrating twice.
            </p>
          </DocSection>

          {/* 03 Quickstart */}
          <DocSection id="quickstart" index="03" title="Quickstart" jp="開始">
            <ol className="flex flex-col border-t border-white/[0.1]">
              {[
                { t: 'Create an account', d: 'Sign up with your email. Free, no card.' },
                { t: 'Create a project', d: 'In Policy Studio, add a project per app or environment, e.g. storefront-prod.' },
                { t: 'Add a policy', d: 'Pick an endpoint (e.g. /api/orders), a limit (e.g. 20 requests per second, burst 40) and what to count per (IP, user, …).' },
                { t: 'Create an API key', d: 'In Key Studio. Copy it immediately; it is shown only once. Store it as LIMITZZ_API_KEY.' },
                { t: 'Call the check API', d: 'Before handling a request, POST to /v1/check. Continue on 200, return 429 on 429.' },
              ].map((s, i) => (
                <li key={s.t} className="grid grid-cols-[48px_1fr] gap-4 py-4 border-b border-white/[0.1]">
                  <span className="font-[family-name:var(--font-display)] text-2xl font-bold text-transparent [-webkit-text-stroke:1px_#ef233c]">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <div>
                    <p className="text-[#f2efe9] font-semibold">{s.t}</p>
                    <p className="text-sm text-[#8f8a85] mt-0.5">{s.d}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap gap-x-8 gap-y-3">
              <button onClick={() => onNavigate('policies')} className="btn-line">
                Open Policy Studio <ArrowUpRight className="w-4 h-4" />
              </button>
              <button onClick={() => onNavigate('keys')} className="btn-line">
                Open Key Studio <ArrowUpRight className="w-4 h-4" />
              </button>
            </div>
            <Callout>
              Want to see it before signing up? The <button className="text-[#ff5a36] underline underline-offset-2" onClick={() => onNavigate('landing')}>test console</button> on the home page runs against sample policies with no account.
            </Callout>
          </DocSection>

          {/* 04 API keys */}
          <DocSection id="api-keys" index="04" title="API keys" jp="鍵">
            <p>
              API keys identify your account when your backend calls Limitzz. They look like <C>limitzz_3f9a1c…_…</C> and are sent in
              the <C>X-API-Key</C> header.
            </p>
            <Table
              head={['Action', 'How']}
              rows={[
                ['Create', 'Key Studio → New key. Give it a name that says where it’s used, e.g. checkout-service (prod). Optionally set an expiry and the server IPs allowed to use it.'],
                ['Copy', 'The full key is displayed once, right after creation. If you lose it, revoke it and create a new one.'],
                ['Edit', 'The pencil button changes a key’s name and allowed server IPs. Changes apply from the next check; expiry is fixed at creation.'],
                ['Expire', 'Pick 30, 60 or 90 days or a custom date. Once a key expires, checks with it fail with 401 and it can’t be turned back on; create a new key instead.'],
                ['Deactivate', 'The power button pauses a key. Checks with it fail with 401 until you turn it back on.'],
                ['Revoke', 'The bin button deletes a key permanently. Use it when a key leaks or a service is retired.'],
                ['Rotate', 'Create a second key, deploy it, then revoke the old one. Your plan allows 2 active keys, which is exactly what rotation needs.'],
              ]}
            />
            <Callout tone="warn">
              Keys belong on your server only: environment variables or a secret manager. Never ship one in browser JavaScript or a
              mobile app, and never commit it to git.
            </Callout>

            <h3 className="field-label !text-[#f2efe9] mt-2">Expiring keys</h3>
            <p>
              Time-limited keys suit staging, contractors and CI pipelines: they stop working on their own. Key Studio marks them{' '}
              <strong className="text-[#f43f5e]">Expired</strong> the moment they lapse, and they no longer count towards your 2
              active keys once they’re switched off.
            </p>

            <h3 className="field-label !text-[#f2efe9] mt-2">Allowed server IPs</h3>
            <p>
              You can lock a key to the servers allowed to use it: a list of IPv4 / IPv6 addresses and CIDR blocks, e.g.{' '}
              <C>203.0.113.7, 198.51.100.0/24, 2001:db8::/32</C>. Limitzz compares the list with the IP address of the server
              that calls <C>/v1/check</C>. A check from any other address is answered with <C>403 Forbidden</C>, so a leaked
              key is useless outside your infrastructure. Leave the list empty to allow any IP.
            </p>
            <Table
              head={['Your setup', 'What to allow']}
              rows={[
                ['Single server or VM', 'Its public IP.'],
                ['Cloud NAT gateway / fixed egress', 'The NAT gateway’s public IP(s).'],
                ['Kubernetes cluster', 'The cluster’s egress IPs (or the NAT in front of the nodes).'],
                ['Serverless or changing IPs', 'Leave the list empty; IPs aren’t stable enough to allow-list.'],
              ]}
            />
            <Callout>
              The <C>clientIp</C> field in the request body has nothing to do with this list: it identifies <em>your</em> user
              for per-IP policies, and changing it can’t unlock a restricted key. Limitzz works out the calling server’s
              address itself, so you don’t need to send anything extra.
            </Callout>
          </DocSection>

          {/* 05 Policies */}
          <DocSection id="policies" index="05" title="Policies" jp="規則">
            <p>
              A policy is attached to one <strong className="text-[#f2efe9]">endpoint</strong> inside a project. When you call the
              check API with that endpoint, its policy decides. The endpoint is a label you choose. It doesn’t have to be a real
              URL, but it must match what your backend sends, character for character.
            </p>

            <h3 className="field-label !text-[#f2efe9] mt-2">Limit types</h3>
            <Table
              head={['Type', 'Settings', 'Use it for']}
              rows={[
                [
                  'Rate + burst',
                  <>
                    <C>Requests</C> per <C>Per (ms)</C>, plus a <C>Burst size</C>
                  </>,
                  'User-facing APIs. Allows a short burst (a page loading several resources) then holds callers to a steady rate.',
                ],
                [
                  'Fixed window',
                  <>
                    <C>Requests</C> per <C>Window (ms)</C>
                  </>,
                  'Quotas and plans: “1,000 requests per hour”. The count resets when the window ends.',
                ],
              ]}
            />

            <h3 className="field-label !text-[#f2efe9] mt-2">Count requests per</h3>
            <Table
              head={['Option', 'Send in each check', 'Effect']}
              rows={[
                ['Client IP', <C>clientIp</C>, 'Each IP has its own allowance. Best for anonymous traffic and login routes.'],
                ['User ID', <C>userId</C>, 'Each user has their own allowance, even across devices and networks.'],
                ['Endpoint', <C>endpoint</C>, 'One shared allowance for everyone. Protects a fragile downstream.'],
                ['Combined', 'the chosen fields', 'Each unique combination (e.g. user + IP) has its own allowance.'],
              ]}
            />

            <h3 className="field-label !text-[#f2efe9] mt-2">If a decision can’t be made</h3>
            <p>
              Choose per policy what happens in the rare case Limitzz can’t reach a decision. <strong className="text-[#4edea3]">Allow</strong>{' '}
              keeps your API available. <strong className="text-[#f43f5e]">Block</strong> keeps it protected. Either way the response
              carries <C>X-RateLimit-Degraded: true</C> so you can log it.
            </p>

            <h3 className="field-label !text-[#f2efe9] mt-2">Sensitive routes</h3>
            <p>
              Attackers go after a few kinds of routes first. When a policy’s endpoint looks like one of them, Limitzz adds a
              stricter extra limit per end user on top of the policy, shared across all your routes of the same kind (for
              example every login endpoint). It counts the <C>clientIp</C> you send, else the <C>userId</C>, else your
              server’s IP.
            </p>
            <Table
              head={['Route kind', 'Recognised from', 'Default allowance per end user']}
              rows={[
                ['Login', <><C>/login</C>, <C>/signin</C>, <C>/auth/token</C></>, '10 per minute'],
                ['One-time codes', <><C>/otp</C>, <C>/mfa</C>, <C>/verify-code</C></>, '5 per 5 minutes'],
                ['Sign-up', <><C>/signup</C>, <C>/register</C></>, '5 per hour'],
                ['Password reset', <><C>/forgot-password</C>, <C>/password/reset</C></>, '5 per hour'],
                ['Search', <><C>/search</C>, <C>/autocomplete</C></>, '120 per minute'],
                ['Checkout & payments', <><C>/checkout</C>, <C>/payments</C></>, '30 per minute'],
              ]}
            />
            <p>
              Each policy can pick the route kind itself, opt out, or set its own allowance. The protection has three modes,
              set for your whole account in Policy Studio or per policy:
            </p>
            <Table
              head={['Mode', 'What happens']}
              rows={[
                ['Off', 'No extra limit.'],
                ['Shadow (default)', 'Counted and recorded, never blocks. Use it to see what would be refused before you turn it on.'],
                ['Enforce', <>Callers over the allowance get a <C>429</C> with <C>Retry-After</C> and reason <C>SENSITIVE_ROUTE_GUARD</C>.</>],
              ]}
            />
          </DocSection>

          {/* 06 Check API */}
          <DocSection id="check-api" index="06" title="The check API" jp="判定">
            <div className="flex items-center gap-3 font-mono text-sm">
              <span className="stamp text-[#4edea3]">POST</span>
              <span className="text-[#f2efe9] break-all">{API_BASE}/v1/check</span>
            </div>

            <h3 className="field-label !text-[#f2efe9] mt-2">Request</h3>
            <Table
              head={['Field', 'Type', 'Description']}
              rows={[
                [<C>X-API-Key</C>, 'header', 'Required. Your API key.'],
                [<C>endpoint</C>, 'string', 'Required. The endpoint of the policy to apply, e.g. /api/orders.'],
                [<C>userId</C>, 'string', 'Required if the policy counts per user.'],
                [<C>clientIp</C>, 'string', 'Required if the policy counts per IP. Use the real client IP, not your load balancer’s.'],
                [<C>projectId</C>, 'uuid', 'Optional. Needed only if two of your projects define the same endpoint.'],
                [
                  <C>path</C>,
                  'string',
                  <>Optional. The concrete path, e.g. <C>/api/orders/1003</C>, when <C>endpoint</C> is a template. Used only to spot ID walking and path scanning; never part of the limit key. Max 2,048 characters.</>,
                ],
                [<C>projectName</C>, 'string', 'Optional. Look the endpoint up in the project with this name (instead of projectId).'],
                [
                  <C>createIfNotExist</C>,
                  'boolean',
                  <>Optional. Create the policy if none exists for the endpoint. Needs a key with the Manage permission and auto-creation switched on in Policy Studio.</>,
                ],
                [<C>policy</C>, 'object', <>Optional. Settings for a policy created by <C>createIfNotExist</C>: <C>algorithmType</C>, <C>algorithmConfig</C>, <C>keyStrategy</C>, <C>failMode</C>. Never changes an existing policy.</>],
                [
                  <C>deviceFingerprint</C>,
                  'string',
                  <>Optional. <C>ds1.&lt;64 hex&gt;</C> from the device-signals browser package; used only when device signals are switched on for your account.</>,
                ],
              ]}
            />

            <h3 className="field-label !text-[#f2efe9] mt-2">Create policies from code</h3>
            <p>
              With a key that has the <em>Manage</em> permission, your code can create projects and policies itself: call{' '}
              <C>PUT /projects/by-name/&lt;name&gt;</C> once at start-up (returns the project, creating it if needed), then
              send <C>createIfNotExist: true</C> on checks. A missing policy is created from your <C>policy</C> template (or the
              account default), the request is decided under it, and the answer carries <C>POLICY_CREATED</C> with{' '}
              <C>policyId</C> and <C>projectId</C>. Without <C>projectId</C> or <C>projectName</C> new policies go to a project
              called <C>Default</C>.
            </p>
            <CodeBlock
              label="Check that creates its policy on first use"
              code={`POST ${API_BASE}/v1/check
X-API-Key: <key with Manage permission>

{ "endpoint": "/api/orders/{id}", "clientIp": "203.0.113.7", "projectName": "checkout-service",
  "createIfNotExist": true,
  "policy": { "algorithmType": "TOKEN_BUCKET", "keyStrategy": { "type": "IP" }, "failMode": "FAIL_OPEN",
              "algorithmConfig": { "capacity": 100, "refillRate": 10, "refillIntervalMs": 1000, "ttlMs": 60000 } } }`}
            />
            <Callout tone="warn">
              Send the route <em>template</em> (<C>/api/orders/{'{id}'}</C>), never the raw path (<C>/api/orders/1003</C>):
              each distinct endpoint becomes a policy. Accounts are capped at {limits.maxPolicies ?? 200} policies and{' '}
              {limits.maxProjects ?? 20} projects, and auto-creation is throttled per minute (<C>POLICY_CREATION_THROTTLED</C>).
              An existing policy always wins; if your template differs, the answer carries{' '}
              <C>X-Limitzz-Policy-Template: ignored</C>.
            </Callout>

            <h3 className="field-label !text-[#f2efe9] mt-2">Response: allowed</h3>
            <CodeBlock
              label="200 OK"
              code={`HTTP/1.1 200 OK
X-RateLimit-Limit: 40
X-RateLimit-Remaining: 39
X-RateLimit-Reset: 1

{ "allowed": true, "remaining": 39, "resetAfterMs": 1000, "retryAfterMs": null, "reason": null,
  "decisionId": "01JD3Z8X6Q4M2N7R5T9V0W1Y2K", "reasons": [] }`}
            />

            <h3 className="field-label !text-[#f2efe9] mt-2">Response: limited</h3>
            <CodeBlock
              label="429 Too Many Requests"
              code={`HTTP/1.1 429 Too Many Requests
X-RateLimit-Limit: 40
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 1
Retry-After: 1

{ "allowed": false, "remaining": 0, "resetAfterMs": 1000, "retryAfterMs": 1000, "reason": "RATE_LIMIT_EXCEEDED",
  "decisionId": "01JD3Z8XA1B2C3D4E5F6G7H8J9", "reasons": ["RATE_LIMIT_EXCEEDED"] }`}
            />

            <h3 className="field-label !text-[#f2efe9] mt-2">Headers</h3>
            <Table
              head={['Header', 'Meaning']}
              rows={[
                [<C>X-RateLimit-Limit</C>, 'The caller’s maximum allowance under this policy.'],
                [<C>X-RateLimit-Remaining</C>, 'Requests left before the caller is limited.'],
                [<C>X-RateLimit-Reset</C>, 'Seconds until the allowance refills or the window resets.'],
                [<C>Retry-After</C>, 'On 429 only: seconds the client should wait before retrying.'],
                [<C>X-RateLimit-Degraded</C>, 'Present when the decision came from your outage setting.'],
              ]}
            />

            <h3 className="field-label !text-[#f2efe9] mt-2">Decision ID and reasons</h3>
            <p>
              Every response, including errors, carries a <C>decisionId</C> and a <C>reasons</C> list (empty when the request
              is simply allowed). Log the <C>decisionId</C> with your request: quote it when you contact support and we can
              see exactly what was decided and why. Handle unknown reason codes generically; new ones are added as protection
              grows.
            </p>
            <Table
              head={['Reason', 'Status', 'Meaning']}
              rows={REASON_ROWS.map(([code, status]) => [<C>{code}</C>, status, describeReason(code)])}
            />

            <h3 className="field-label !text-[#f2efe9] mt-2">Errors</h3>
            <Table
              head={['Status', 'Cause', 'Fix']}
              rows={[
                ['400', 'Missing endpoint, malformed JSON, or the endpoint exists in several of your projects.', 'Send a JSON body with endpoint; add projectId if it’s ambiguous.'],
                ['401', 'X-API-Key missing, wrong, expired or deactivated.', 'Check the key in Key Studio; replace expired keys.'],
                [
                  '403',
                  <>
                    <C>"error": "Quota Exceeded"</C>: your key used up its daily or lifetime checks.
                  </>,
                  <>Daily quota: wait for <C>Retry-After</C> seconds (resets 00:00 UTC). Lifetime: create a new key.</>,
                ],
                [
                  '403',
                  <>
                    <C>"error": "Forbidden"</C>: the server calling Limitzz isn’t in the key’s allowed IPs (the message names its IP).
                  </>,
                  'Call from an allowed server, or add that server’s public / egress IP to the key.',
                ],
                ['404', 'No active policy for this endpoint.', 'Create or activate a policy, or fix the endpoint string.'],
                ['5xx', 'Something went wrong on our side.', 'Apply your outage choice and retry later.'],
              ]}
            />
            <CodeBlock
              label="Error body"
              code={`{ "status": 404, "timestamp": "2026-10-24 12:00:00", "error": "Not Found",
  "message": "No active rate limit policy configured for endpoint: /api/orders", "fieldErrors": null,
  "decisionId": "01JD3Z8XC9D8E7F6G5H4J3K2M1", "reasons": ["POLICY_NOT_FOUND"] }`}
            />
            <Callout>
              <C>429</C> is about <em>your</em> users: pass it on to them. <C>403 Quota Exceeded</C> is about <em>your</em> Limitzz
              plan: don’t forward it to your users; log it and apply your outage choice (let requests through, or reject them)
              until the quota resets. A <C>403 Forbidden</C> means the key is being used from a server that isn’t on its allowed
              list: a misconfiguration or a leaked key, so alert on it rather than passing it to users. Treat any other non-200
              like an outage.
            </Callout>
          </DocSection>

          {/* 07 Report outcomes */}
          <DocSection id="feedback" index="07" title="Report outcomes" jp="報告">
            <p>
              Limitzz sees the request, not what your app did with it. Reporting the outcome lets it catch credential stuffing
              (many usernames failing from one caller) and enumeration (a caller getting mostly 404s). Send it after your handler
              runs, for requests that were allowed, using the <C>decisionId</C> from <C>/v1/check</C>.
            </p>
            <div className="flex items-center gap-3 font-mono text-sm">
              <span className="stamp text-[#4edea3]">POST</span>
              <span className="text-[#f2efe9] break-all">{API_BASE}/v1/feedback</span>
            </div>
            <Table
              head={['Field', 'Type', 'Description']}
              rows={[
                [<C>X-API-Key</C>, 'header', 'Required. The same key you use for /v1/check.'],
                [<C>decisionId</C>, 'string', 'Required. The decisionId of the check, within 5 minutes; each decision once.'],
                [<C>outcome</C>, 'string', <>One of the outcome codes below (<C>SUCCESS</C> / <C>FAILURE</C> for anything generic). Unknown codes are refused with 400.</>],
                [<C>statusCode</C>, 'number', <>The HTTP status your app returned (100-599). <C>404</C> counts toward the enumeration signal.</>],
              ]}
            />
            <h3 className="field-label !text-[#f2efe9] mt-2">Outcome codes for sign-in</h3>
            <p className="text-sm">
              The more precise the code, the earlier an attack is told apart from a forgetful user. Sending any of these
              counts the request as a sign-in attempt, even if its route is not recognised as a login route.
            </p>
            <Table
              head={['Code', 'Send when', 'What it helps catch']}
              rows={[
                [<C>LOGIN_SUCCESS</C>, 'The credentials were correct.', 'An attacker finally getting in after many failures.'],
                [<C>LOGIN_FAILED_UNKNOWN_USER</C>, 'No account has that username or email.', 'Stolen password lists: most of their accounts do not exist on your site.'],
                [<C>LOGIN_FAILED_BAD_PASSWORD</C>, 'The account exists; the password was wrong.', 'One account attacked from many addresses (it is watched, never throttled).'],
                [<C>ACCOUNT_LOCKED</C>, 'Your own lockout was triggered.', 'One address locking several accounts.'],
                [<C>MFA_FAILED</C>, 'A second factor (authenticator, security key, push) was wrong.', 'Guessing second factors.'],
                [<C>OTP_FAILED</C>, 'A one-time code (SMS, email) was wrong or expired.', 'Guessing one-time codes.'],
                [<C>PASSWORD_RESET_REQUESTED</C>, 'A reset message was sent.', 'Mass reset requests across many accounts.'],
              ]}
            />
            <p className="text-sm">Send <C>outcome</C>, <C>statusCode</C>, or both. The answer is always <C>202</C>:</p>
            <CodeBlock
              label="202 Accepted"
              code={`{ "decisionId": "01JD3Z8X6Q4M2N7R5T9V0W1Y2K", "accepted": true, "linked": true }`}
            />
            <CodeBlock
              label="Node.js · report a login result"
              code={`const check = await limitzz.check({ endpoint: '/login', clientIp, userId: username });
if (!check.allowed) return res.status(429).set('Retry-After', check.retryAfter).end();

const userExists = await accounts.exists(username);
const ok = userExists && (await verifyPassword(username, password));
// Fire and forget: never make the login wait for the report
fetch('${API_BASE}/v1/feedback', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-API-Key': process.env.LIMITZZ_API_KEY },
  body: JSON.stringify({ decisionId: check.decisionId,
    outcome: ok ? 'LOGIN_SUCCESS' : userExists ? 'LOGIN_FAILED_BAD_PASSWORD' : 'LOGIN_FAILED_UNKNOWN_USER' }),
}).catch(() => {});`}
            />
            <CodeBlock
              label="curl"
              code={`curl -X POST ${API_BASE}/v1/feedback \
  -H "X-API-Key: $LIMITZZ_API_KEY" -H "Content-Type: application/json" \
  -d '{"decisionId":"01JD3Z8X6Q4M2N7R5T9V0W1Y2K","statusCode":404}'`}
            />
            <Callout>
              <C>linked: false</C> means the report was accepted but not used: the decision is older than 5 minutes, was already
              reported, or the credential-stuffing and enumeration detectors are switched off for that policy. Send the username
              as <C>userId</C> in the login check so distinct usernames can be counted.
            </Callout>
          </DocSection>

          {/* 08 Integrations */}
          <DocSection id="integrations" index="08" title="Integrations" jp="統合">
            <p>
              Any language that can make an HTTP request works. Each example below checks before the handler runs, forwards{' '}
              <C>Retry-After</C> on 429, uses a short timeout, and fails open if Limitzz can’t be reached. Set{' '}
              <C>LIMITZZ_API_KEY</C> in your environment first.
            </p>

            <div className="border border-white/[0.1]">
              <div className="flex overflow-x-auto border-b border-white/[0.1]" role="tablist">
                {DOC_LANGUAGES.map(l => (
                  <button
                    key={l.id}
                    role="tab"
                    aria-selected={lang === l.id}
                    onClick={() => setLang(l.id)}
                    className={`shrink-0 px-4 py-2.5 text-xs font-mono uppercase tracking-[0.08em] border-b-2 -mb-px transition-colors ${
                      lang === l.id ? 'border-[#ef233c] text-[#f2efe9] bg-white/[0.03]' : 'border-transparent text-[#77716c] hover:text-[#e5e1e4]'
                    }`}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
              <div className="p-3">
                <CodeBlock label={`${currentLang.label} · ${currentLang.framework}`} code={integrationSnippet(lang, API_BASE)} />
              </div>
            </div>

            <p className="text-sm">
              Policy Studio can also generate a ready-made snippet for a specific policy: open a policy and press the{' '}
              <C>&lt;/&gt;</C> button.
            </p>

            <h3 className="field-label !text-[#f2efe9] mt-2">Retrying limited requests</h3>
            <p>
              On the <em>calling</em> side (your own clients, SDKs, jobs) honour <C>Retry-After</C> first and fall back to
              exponential backoff with jitter, so retries spread out instead of arriving in a wave.
            </p>
            <CodeBlock
              label="JavaScript · retry with Retry-After and backoff"
              code={`async function fetchWithBackoff(url, init = {}, maxRetries = 5) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, init);
    if (res.status !== 429 || attempt === maxRetries) return res;

    // Prefer the server's hint; otherwise back off exponentially (0.5s, 1s, 2s, ...) capped at 30s
    const retryAfter = Number(res.headers.get("Retry-After"));
    const backoffMs = Number.isFinite(retryAfter) && retryAfter > 0
      ? retryAfter * 1000
      : Math.min(30_000, 500 * 2 ** attempt);

    // Full jitter keeps many clients from retrying in lockstep
    await new Promise(r => setTimeout(r, Math.random() * backoffMs));
  }
}`}
            />
          </DocSection>

          {/* 08 Limits */}
          <DocSection id="limits" index="09" title="Plans & limits" jp="上限">
            <Table
              head={['', 'Demo (no account)', 'Free account']}
              rows={[
                ['Where', 'Test console on the home page', 'Your own backend via the check API'],
                ['Checks', `${n(limits.guestLifetimeChecks)} per device, lifetime`, `${n(limits.dailyChecksPerKey)} per key per day, ${n(limits.lifetimeChecksPerKey)} per key lifetime`],
                ['API keys', '-', `${n(limits.maxActiveKeys)} active at a time`],
                ['Policies', 'Sample policies only', 'Your own projects and policies'],
                ['Test console run size', 'Up to 50 requests', 'Up to 500 requests'],
                ['Daily reset', '-', '00:00 UTC'],
                ['Key options', '-', 'Optional expiry and allowed server IPs per key'],
              ]}
            />

            <h3 className="field-label !text-[#f2efe9] mt-2">Sign-in security</h3>
            <Table
              head={['Protection', 'Limit', 'What you’ll see']}
              rows={[
                ['Failed sign-ins', '5 wrong passwords for an account', 'Sign-in locked for 15 minutes, with a countdown. It clears on its own; a successful sign-in resets the count.'],
                ['Password reset codes', '3 per account every 15 minutes, 10 per network per hour', 'The “send code” button waits until you can request another.'],
                ['Requests to sign-in pages', '30 per minute per network', 'A short wait before you can try again.'],
              ]}
            />
            <p className="text-sm">
              Checks that are limited (429) still count toward your key’s quota: every check is a decision. When a quota runs out,
              checks return <C>403 Quota Exceeded</C> (with <C>Retry-After</C> for the daily quota) until it resets. Creating a third
              active key returns the same 403. Need more? Get in touch through GitHub.
            </p>
          </DocSection>

          {/* 09 Best practices */}
          <DocSection id="practices" index="10" title="Best practices" jp="心得">
            <ul className="flex flex-col border-t border-white/[0.1]">
              {[
                ['Check on the server', 'Call Limitzz from your backend or gateway, never from the browser. A client can simply skip a check it controls.'],
                ['Use a short timeout', '300–800 ms is plenty. Decide up front whether a timeout means allow or block.'],
                ['Send the real client IP', 'Behind a proxy or load balancer, read it from X-Forwarded-For (first entry), or every user will share one IP.'],
                ['Pass Retry-After along', 'Well-behaved clients and SDKs back off automatically when they see it.'],
                ['Tight limits on auth routes', 'Login, sign-up, OTP and password reset deserve their own strict per-IP policies.'],
                ['One project per environment', 'Keep staging and production separate so testing never eats production allowances.'],
                ['Name keys after their service', 'When something leaks or misbehaves, you’ll know exactly which key to revoke.'],
              ].map(([t, d]) => (
                <li key={t} className="grid sm:grid-cols-[220px_1fr] gap-x-6 gap-y-1 py-4 border-b border-white/[0.1]">
                  <span className="text-[#f2efe9] font-semibold">{t}</span>
                  <span className="text-sm text-[#8f8a85]">{d}</span>
                </li>
              ))}
            </ul>
          </DocSection>
        </article>

        {/* Right rail: Mahoraga + quick reference (wide screens only) */}
        <aside className="hidden xl:block">
          <div className="sticky top-24 flex flex-col gap-6">
            <figure>
              <div className="relative aspect-[480/624] overflow-hidden">
                <video
                  className="absolute inset-0 w-full h-full object-cover scale-110 mix-blend-screen [mask-image:radial-gradient(ellipse_closest-side_at_center,#000_70%,transparent_100%)]"
                  src="/media/mahoraga-crimson.mp4"
                  poster="/media/mahoraga-crimson.jpg"
                  autoPlay
                  muted
                  loop
                  playsInline
                  aria-hidden
                />
              </div>
              <figcaption className="mt-2 flex justify-between font-mono text-[10.5px] uppercase tracking-[0.16em] text-[#5f5a56]">
                <span>Fig. 2 — Adaptation</span>
                <span className="font-[family-name:var(--font-jp)] normal-case tracking-normal">魔虚羅</span>
              </figcaption>
            </figure>

            {/* Quick reference */}
            <div className="panel panel-accent">
              <p className="px-4 py-2.5 border-b border-white/[0.08] field-label">Quick reference</p>
              <dl className="divide-y divide-white/[0.06] text-[12px]">
                <div className="px-4 py-3">
                  <dt className="field-label !text-[10px]">Endpoint</dt>
                  <dd className="mt-1 font-mono text-[#f2efe9] break-all">POST {API_BASE}/v1/check</dd>
                </div>
                <div className="px-4 py-3">
                  <dt className="field-label !text-[10px]">Auth header</dt>
                  <dd className="mt-1 font-mono text-[#ff5a36]">X-API-Key: limitzz_…</dd>
                </div>
                <div className="px-4 py-3">
                  <dt className="field-label !text-[10px]">Body</dt>
                  <dd className="mt-1 font-mono text-[#c9c4bd]">endpoint, userId?, clientIp?</dd>
                </div>
                <div className="px-4 py-3 grid grid-cols-[44px_1fr] gap-y-1.5 font-mono">
                  <dt className="text-[#4edea3]">200</dt>
                  <dd className="text-[#c9c4bd]">allowed, continue</dd>
                  <dt className="text-[#f43f5e]">429</dt>
                  <dd className="text-[#c9c4bd]">limited, send Retry-After</dd>
                  <dt className="text-[#ff5a36]">403</dt>
                  <dd className="text-[#c9c4bd]">quota used up, or calling server not allowed</dd>
                  <dt className="text-[#77716c]">other</dt>
                  <dd className="text-[#c9c4bd]">apply outage choice</dd>
                </div>
                <div className="px-4 py-3">
                  <dt className="field-label !text-[10px]">Free plan</dt>
                  <dd className="mt-1 text-[#c9c4bd]">
                    {n(limits.maxActiveKeys)} keys · {n(limits.dailyChecksPerKey)} checks/key/day · resets 00:00 UTC
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
