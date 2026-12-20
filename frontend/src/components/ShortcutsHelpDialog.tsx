import { Button, Dialog } from "./ui";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

type ShortcutGroup = {
  heading: string;
  items: { keys: string[]; description: string }[];
};

const GROUPS: ShortcutGroup[] = [
  {
    heading: "Command modes & help",
    items: [
      { keys: ["/"], description: "Open slim Vim command bar at the bottom (also :)" },
      { keys: ["Ctrl", "K"], description: "Toggle docked right-side Command Console" },
      { keys: ["?"], description: "Toggle this keyboard reference" },
      { keys: ["Esc"], description: "Leave input / close bottom command bar" },
    ],
  },
  {
    heading: "Navigation (g leader)",
    items: [
      { keys: ["g", "o"], description: "Go to Overview" },
      { keys: ["g", "s"], description: "Go to Scan" },
      { keys: ["g", "r"], description: "Go to Regelwerk rules" },
      { keys: ["g", "h"], description: "Go to History" },
      { keys: ["g", "v"], description: "Go to Review" },
      { keys: ["g", ","], description: "Open Settings (also Ctrl+,)" },
      { keys: ["H"], description: "Go back to previous view" },
    ],
  },
  {
    heading: "Scrolling & panes",
    items: [
      { keys: ["j", "k"], description: "Scroll active pane / overlay (or Scan row cursor)" },
      { keys: ["Ctrl+D", "Ctrl+U"], description: "Half-page scroll down / up" },
      { keys: ["g", "g"], description: "Jump to top / first item" },
      { keys: ["G"], description: "Jump to bottom / last item" },
      { keys: ["Ctrl+W", "h/l/w"], description: "Switch active pane: main / console / cycle (also g w)" },
      { keys: ["Ctrl", "F"], description: "Focus search / filter box on current page" },
      { keys: ["r"], description: "Reload workspace data" },
    ],
  },
  {
    heading: "Scan results (Vim cursor)",
    items: [
      { keys: ["j", "k"], description: "Move active row cursor down / up" },
      { keys: ["x"], description: "Toggle selection on focused candidate (also Space)" },
      { keys: ["Enter"], description: "Inspect candidate evidence drawer (also o)" },
      { keys: ["y"], description: "Yank (copy) focused candidate path" },
      { keys: ["e"], description: "Reveal focused candidate in File Explorer" },
      { keys: ["n", "p"], description: "Next / previous results page" },
    ],
  },
];

export default function ShortcutsHelpDialog({ open, onOpenChange }: Props) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Keyboard controls"
      description="Vim-inspired Normal mode bindings. Single-key shortcuts pause automatically while typing in an input; press Esc to return to Normal mode."
      footer={<Button onClick={() => onOpenChange(false)}>Close</Button>}
    >
      <div className="shortcuts-grid">
        {GROUPS.map((group) => (
          <section key={group.heading} className="shortcuts-group">
            <h3 className="shortcuts-group__title">{group.heading}</h3>
            <ul className="shortcuts-list">
              {group.items.map((item) => (
                <li key={item.description} className="shortcuts-row">
                  <span className="shortcuts-row__desc">{item.description}</span>
                  <span className="kbd-seq">
                    {item.keys.map((key, idx) => (
                      <kbd key={`${group.heading}-${item.description}-${idx}`} className="kbd-key">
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
