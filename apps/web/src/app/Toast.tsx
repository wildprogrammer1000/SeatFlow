"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { CircleCheck, Info, TriangleAlert, CircleAlert, X } from "lucide-react";
import "./toast.css";

const icons = {
  success: CircleCheck,
  info: Info,
  warning: TriangleAlert,
  error: CircleAlert,
};
type Toast = {
  id: number;
  message: string;
  tone: keyof typeof icons;
  action?: { label: string; run: () => void };
};
type Notify = (
  message: string,
  tone?: Toast["tone"],
  action?: Toast["action"],
) => () => void;
const Context = createContext<Notify | null>(null);
export function useToast() {
  const notify = useContext(Context);
  if (!notify) throw Error("ToastProvider is required");
  return notify;
}
function Notification({
  item,
  remove,
}: {
  item: Toast;
  remove: (id: number) => void;
}) {
  const [hover, setHover] = useState(false),
    [focus, setFocus] = useState(false);
  const { id, message, tone, action } = item;
  const Icon = icons[tone];
  const urgent = tone === "error" || tone === "warning";
  useEffect(() => {
    if (hover || focus) return;
    const timer = setTimeout(() => remove(id), urgent || action ? 5000 : 3000);
    return () => clearTimeout(timer);
  }, [id, urgent, action, remove, hover, focus]);
  return (
    <div
      className={"sfToast " + tone}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false);
      }}
    >
      <Icon size={21} aria-hidden />
      <span role={urgent ? "alert" : "status"}>{message}</span>
      {action && (
        <button
          type="button"
          onClick={() => {
            remove(id);
            action.run();
          }}
        >
          {action.label}
        </button>
      )}
      <button type="button" aria-label="알림 닫기" onClick={() => remove(id)}>
        <X size={17} />
      </button>
    </div>
  );
}
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const seq = useRef(0);
  const remove = useCallback(
    (id: number) => setItems((prev) => prev.filter((t) => t.id !== id)),
    [],
  );
  const notify = useCallback<Notify>(
    (message, tone = "success", action) => {
      const id = ++seq.current;
      setItems((prev) => [
        ...prev.filter((t) => t.message !== message).slice(-2),
        { id, message, tone, action },
      ]);
      return () => remove(id);
    },
    [remove],
  );
  return (
    <Context.Provider value={notify}>
      {children}
      <aside className="sfToastStack" aria-label="작업 알림">
        {items.map((item) => (
          <Notification key={item.id} item={item} remove={remove} />
        ))}
      </aside>
    </Context.Provider>
  );
}
