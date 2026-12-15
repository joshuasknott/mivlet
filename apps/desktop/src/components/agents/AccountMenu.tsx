import { useEffect, useId, useRef, useState } from "react";
import { CaretDown } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretLeft } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CaretRight } from "@phosphor-icons/react/dist/csr/CaretRight";
import { Gauge } from "@phosphor-icons/react/dist/csr/Gauge";
import { Gear } from "@phosphor-icons/react/dist/csr/Gear";
import { Lifebuoy } from "@phosphor-icons/react/dist/csr/Lifebuoy";
import { SignOut } from "@phosphor-icons/react/dist/csr/SignOut";

export function AccountMenu({ name, onUsage, onSettings, onSignOut, onSearch, onSingleView }: {
  name: string;
  onUsage: () => void;
  onSettings: () => void;
  onSignOut: () => void;
  onSearch?: () => void;
  onSingleView?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [help, setHelp] = useState(false);
  const menuId = useId();
  const openingIndex = useRef(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")[openingIndex.current]?.focus();
    openingIndex.current = 0;
  }, [open, help]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);
  const choose = (action: () => void) => {
    setOpen(false);
    triggerRef.current?.focus();
    action();
  };
  const back = () => { openingIndex.current = 2; setHelp(false); };
  return (
    <div className="account-menu" ref={rootRef} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={(event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (help) { back(); return; }
        setOpen(false);
        triggerRef.current?.focus();
      }
      if (open && help && event.key === "ArrowLeft") { event.preventDefault(); back(); return; }
      if (!open || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
      const current = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
        : (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    }}>
      <button ref={triggerRef} className="agent-sidebar__profile" type="button"
        aria-label={`Account for ${name}`}
        aria-haspopup="menu" aria-controls={open ? menuId : undefined} aria-expanded={open}
        onClick={() => { setHelp(false); setOpen(!open); }}
        onKeyDown={(event) => {
          if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
          event.preventDefault(); event.stopPropagation();
          openingIndex.current = event.key === "ArrowUp" ? 3 : 0;
          setHelp(false); setOpen(true);
        }}>
        <span className="agent-sidebar__profile-avatar">{name.trim().slice(0, 1).toUpperCase() || "F"}</span>
        <span>{name}</span><CaretDown size={14} aria-hidden="true" />
      </button>
      {open ? <div ref={menuRef} id={menuId} className="account-menu__popover" role="menu" aria-label={help ? "Help" : "Account"}>
        {help ? <>
          <button type="button" role="menuitem" aria-label="Back to account" onClick={back}><CaretLeft size={18} aria-hidden="true" />Help</button>
          <button type="button" role="menuitem" disabled={!onSearch} onClick={() => onSearch && choose(onSearch)}><span>Search workspace</span><kbd>Ctrl K</kbd></button>
          <button type="button" role="menuitem" disabled={!onSingleView} onClick={() => onSingleView && choose(onSingleView)}><span>Single conversation</span><kbd>Ctrl ⇧ &#92;</kbd></button>
        </> : <>
          <button type="button" role="menuitem" onClick={() => choose(onUsage)}><Gauge size={18} aria-hidden="true" />Usage</button>
          <button type="button" role="menuitem" onClick={() => choose(onSettings)}><Gear size={18} aria-hidden="true" />Settings</button>
          <button type="button" role="menuitem" className="account-menu__help" aria-haspopup="menu" onClick={() => setHelp(true)}
            onKeyDown={(event) => { if (event.key === "ArrowRight") { event.preventDefault(); setHelp(true); } }}><Lifebuoy size={18} aria-hidden="true" />Help<CaretRight size={14} aria-hidden="true" /></button>
          <button type="button" role="menuitem" onClick={() => choose(onSignOut)}><SignOut size={18} aria-hidden="true" />Log out</button>
        </>}
      </div> : null}
    </div>
  );
}
