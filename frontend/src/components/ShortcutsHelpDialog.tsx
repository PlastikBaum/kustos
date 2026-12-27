import { Button, Dialog } from "./ui";
import { useI18n, type TranslationKey } from "../lib/i18n";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

type ShortcutGroupDef = {
  headingKey: TranslationKey;
  items: { keys: string[]; descKey: TranslationKey }[];
};

const GROUPS: ShortcutGroupDef[] = [
  {
    headingKey: "shortcuts.group.modes",
    items: [
      { keys: ["/"], descKey: "shortcuts.item.vimBar" },
      { keys: ["Ctrl", "Shift", "P"], descKey: "settings.shortcuts.focusCmd" },
      { keys: ["Ctrl", "`"], descKey: "shortcuts.item.console" },
      { keys: ["?"], descKey: "shortcuts.item.help" },
      { keys: ["Esc"], descKey: "shortcuts.item.escape" },
    ],
  },
  {
    headingKey: "shortcuts.group.navigation",
    items: [
      { keys: ["g", "o"], descKey: "shortcuts.item.goOverview" },
      { keys: ["g", "s"], descKey: "shortcuts.item.goScan" },
      { keys: ["g", "r"], descKey: "shortcuts.item.goRules" },
      { keys: ["g", "h"], descKey: "shortcuts.item.goHistory" },
      { keys: ["g", "v"], descKey: "shortcuts.item.goReview" },
      { keys: ["g", ","], descKey: "shortcuts.item.goSettings" },
      { keys: ["H"], descKey: "shortcuts.item.goBack" },
    ],
  },
  {
    headingKey: "shortcuts.group.scrolling",
    items: [
      { keys: ["j", "k"], descKey: "shortcuts.item.scroll" },
      { keys: ["Ctrl+D", "Ctrl+U"], descKey: "shortcuts.item.halfPage" },
      { keys: ["g", "g"], descKey: "shortcuts.item.top" },
      { keys: ["G"], descKey: "shortcuts.item.bottom" },
      { keys: ["Ctrl+W", "h/l/w"], descKey: "shortcuts.item.switchPane" },
      { keys: ["Ctrl", "F"], descKey: "shortcuts.item.focusSearch" },
      { keys: ["r"], descKey: "shortcuts.item.reload" },
    ],
  },
  {
    headingKey: "shortcuts.group.scan",
    items: [
      { keys: ["j", "k"], descKey: "shortcuts.item.cursor" },
      { keys: ["x"], descKey: "shortcuts.item.toggleSelect" },
      { keys: ["Enter"], descKey: "shortcuts.item.inspect" },
      { keys: ["y"], descKey: "shortcuts.item.yank" },
      { keys: ["e"], descKey: "shortcuts.item.reveal" },
      { keys: ["n", "p"], descKey: "shortcuts.item.page" },
    ],
  },
];

export default function ShortcutsHelpDialog({ open, onOpenChange }: Props) {
  const { t } = useI18n();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("shortcuts.title")}
      description={t("shortcuts.desc")}
      draggable
      floating
      footer={<Button onClick={() => onOpenChange(false)}>{t("action.close")}</Button>}
    >
      <div className="shortcuts-grid">
        {GROUPS.map((group) => (
          <section key={group.headingKey} className="shortcuts-group">
            <h3 className="shortcuts-group__title">{t(group.headingKey)}</h3>
            <ul className="shortcuts-list">
              {group.items.map((item) => (
                <li key={item.descKey} className="shortcuts-row">
                  <span className="shortcuts-row__desc">{t(item.descKey)}</span>
                  <span className="kbd-seq">
                    {item.keys.map((key, idx) => (
                      <kbd key={`${group.headingKey}-${item.descKey}-${idx}`} className="kbd-key">
                        {key}
                      </kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
