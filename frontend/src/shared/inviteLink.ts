const NAME_RE = /^[A-Za-z0-9_.-]{2,32}$/;

export type InvitePayload = {
  name: string;
  code: string;
};

export function buildInviteLink(name: string, code: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const params = new URLSearchParams({ join: name, code });
  return `${origin}/#${params.toString()}`;
}

export function buildInviteMessage(name: string, code: string): string {
  const link = buildInviteLink(name, code);
  return [
    `Mời bạn tham gia Annotra với tài khoản "${name}".`,
    `Bấm link sau để kích hoạt (chỉ cần đặt mật khẩu tối thiểu 12 ký tự, link dùng 1 lần trong 24 giờ):`,
    link,
  ].join("\n");
}

export function buildRecoveryMessage(name: string, code: string): string {
  const link = buildInviteLink(name, code);
  return [
    `Link khôi phục tài khoản "${name}" trên Annotra (dùng 1 lần trong 1 giờ, bấm để đặt lại mật khẩu mới):`,
    link,
  ].join("\n");
}

export function parseInviteHash(hash: string): InvitePayload | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!raw) return null;
  const params = new URLSearchParams(raw);
  const name = (params.get("join") ?? "").trim();
  const code = (params.get("code") ?? "").trim();
  if (!NAME_RE.test(name) || !code || code.length > 128) {
    return null;
  }
  return { name, code };
}

export function parseManualInvite(raw: string): {
  name?: string;
  code: string;
} {
  const trimmed = raw.trim();
  const hashIndex = trimmed.indexOf("#");
  if (hashIndex !== -1) {
    const parsed = parseInviteHash(trimmed.slice(hashIndex));
    if (parsed) return parsed;
  }
  const slashMatch = trimmed.match(/^([A-Za-z0-9_.-]{2,32})\s*\/\s*(\S+)$/);
  if (slashMatch) {
    return { name: slashMatch[1], code: slashMatch[2] };
  }
  return { code: trimmed };
}

export function parseInviteNames(raw: string): {
  names: string[];
  invalid: string[];
} {
  const tokens = raw
    .split(/[\s,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const names: string[] = [];
  const invalid: string[] = [];
  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (!NAME_RE.test(lower)) {
      invalid.push(token);
      continue;
    }
    if (!seen.has(lower)) {
      seen.add(lower);
      names.push(lower);
    }
  }
  return { names, invalid };
}
