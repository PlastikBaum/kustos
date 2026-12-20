export type CommandCategory =
  | "Navigation"
  | "Scan & Triage"
  | "Appearance"
  | "Workspace"
  | "Help";

export type CommandResult = {
  ok: boolean;
  message: string;
};

export type PaletteCommand = {
  id: string;
  /** Primary command syntax shown in console/autocomplete, e.g. "theme dark" */
  syntax: string;
  title: string;
  subtitle?: string;
  category: CommandCategory;
  /** Short aliases without leading colon/slash, e.g. ["s", "scan"] */
  aliases?: string[];
  /** Display keybinding tokens, e.g. ["g", "s"] */
  shortcut?: string[];
  keywords?: string[];
  disabled?: boolean;
  run: (args: string) => CommandResult | void;
};

export type ConsoleLogEntry = {
  id: number;
  command: string;
  message: string;
  ok: boolean;
  timestamp: string;
};

/**
 * Scores a command against a user query for live autocomplete and console filtering.
 */
export function scoreCommand(command: PaletteCommand, rawQuery: string): number {
  const cleaned = rawQuery.trim().replace(/^[:/]+/, "").toLowerCase();
  if (!cleaned) {
    return 1;
  }

  const syntax = command.syntax.toLowerCase();
  const aliases = (command.aliases ?? []).map((a) => a.toLowerCase());
  const title = command.title.toLowerCase();
  const subtitle = (command.subtitle ?? "").toLowerCase();
  const category = command.category.toLowerCase();
  const keywords = (command.keywords ?? []).map((k) => k.toLowerCase());

  if (syntax === cleaned || aliases.includes(cleaned)) {
    return 1000;
  }
  if (syntax.startsWith(cleaned) || aliases.some((a) => a.startsWith(cleaned))) {
    return 750;
  }
  if (title.startsWith(cleaned)) {
    return 550;
  }

  const haystack = [syntax, title, subtitle, category, ...aliases, ...keywords].join(" ");
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && tokens.every((tok) => haystack.includes(tok))) {
    return 400;
  }
  if (haystack.includes(cleaned)) {
    return 300;
  }
  if (isSubsequence(cleaned, syntax) || isSubsequence(cleaned, title)) {
    return 150;
  }
  return 0;
}

function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0;
  for (let j = 0; j < haystack.length && i < needle.length; j += 1) {
    if (haystack[j] === needle[i]) {
      i += 1;
    }
  }
  return i === needle.length;
}

export function filterCommands(
  commands: PaletteCommand[],
  query: string,
): PaletteCommand[] {
  return commands
    .filter((cmd) => !cmd.disabled)
    .map((cmd, index) => ({ cmd, score: scoreCommand(cmd, query), index }))
    .filter((item) => item.score > 0)
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.index - b.index))
    .map((item) => item.cmd);
}

/**
 * Parses and executes a typed command line against the command registry.
 * Supports exact syntax/alias matches as well as prefix commands with arguments
 * (for example: "filter cache", "filter risk safe", "go rules").
 */
export function executeCommandLine(
  commands: PaletteCommand[],
  rawInput: string,
): CommandResult {
  const cleaned = rawInput.trim().replace(/^[:/]+/, "").trim();
  if (!cleaned) {
    return { ok: true, message: "" };
  }

  const lower = cleaned.toLowerCase();
  const active = commands.filter((cmd) => !cmd.disabled);

  // 1. Exact syntax or alias match.
  for (const cmd of active) {
    const syntax = cmd.syntax.toLowerCase();
    const aliases = (cmd.aliases ?? []).map((a) => a.toLowerCase());
    if (syntax === lower || aliases.includes(lower)) {
      const res = cmd.run("");
      return res ?? { ok: true, message: cmd.title };
    }
  }

  // 2. Prefix command with trailing arguments (longest prefix wins).
  const prefixMatches: { cmd: PaletteCommand; prefixLen: number; args: string }[] = [];
  for (const cmd of active) {
    const baseTokens = [
      cmd.syntax.split(/\s+</)[0].trim().toLowerCase(),
      ...(cmd.aliases ?? []).map((a) => a.toLowerCase()),
    ].filter(Boolean);

    for (const prefix of baseTokens) {
      if (lower.startsWith(`${prefix} `)) {
        const args = cleaned.slice(prefix.length).trim();
        prefixMatches.push({ cmd, prefixLen: prefix.length, args });
      }
    }
  }

  if (prefixMatches.length > 0) {
    prefixMatches.sort((a, b) => b.prefixLen - a.prefixLen);
    const best = prefixMatches[0];
    const res = best.cmd.run(best.args);
    return res ?? { ok: true, message: best.cmd.title };
  }

  // 3. Fallback to highest-ranked fuzzy match only if unambiguous single strong match.
  const ranked = filterCommands(active, cleaned);
  if (ranked.length === 1) {
    const res = ranked[0].run("");
    return res ?? { ok: true, message: ranked[0].title };
  }

  return {
    ok: false,
    message: `Unknown command '${cleaned}'. Type 'help' to list available commands.`,
  };
}
