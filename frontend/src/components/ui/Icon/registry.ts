import {
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  Briefcase,
  Building,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleCheck,
  CircleExclamationPoint,
  CirclePlus,
  CircleUserRound,
  Clock,
  Copy,
  Download,
  Ellipsis,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  GripVertical,
  Info,
  KeyRound,
  ListFilter,
  LoaderCircle,
  LogOut,
  Mail,
  MailX,
  MapPin,
  Maximize2,
  Menu,
  Minus,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Pencil,
  Phone,
  Play,
  Plus,
  Reply,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Smartphone,
  Star,
  StickyNote,
  Trash,
  Undo2,
  Upload,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";

import LinkedIn from "./brand/LinkedIn";
import WhatsApp from "./brand/WhatsApp";

/**
 * Every icon the app may show, by role name. `mirror` flips a glyph in RTL; give it to
 * glyphs that show horizontal travel or reading order (arrows, side chevrons, undo, reply,
 * send, log-out, external-link, panel open/close). Never to objects, brand marks, vertical
 * chevrons, check/X/plus, the spinner or the clock (clockwise is universal), or `more`.
 *
 * lucide 1.x renamed some glyphs (Building2 → Building, Trash2 → Trash, CircleAlert →
 * CircleExclamationPoint); this is the one place that knows lucide's names.
 */
/** The one stroke of every glyph, on lucide's 24 grid. */
export const ICON_STROKE = 1.5;

export interface IconEntry {
  glyph: LucideIcon;
  mirror?: true;
}

export const REGISTRY = {
  // Navigation
  jobs: { glyph: Briefcase },
  companies: { glyph: Building },
  candidates: { glyph: Users },
  settings: { glyph: Settings },
  menu: { glyph: Menu },
  close: { glyph: X },
  back: { glyph: ArrowLeft, mirror: true },
  forward: { glyph: ArrowRight, mirror: true },
  "chevron-start": { glyph: ChevronLeft, mirror: true },
  "chevron-end": { glyph: ChevronRight, mirror: true },
  "chevron-down": { glyph: ChevronDown },
  "chevron-up": { glyph: ChevronUp },
  "panel-close": { glyph: PanelLeftClose, mirror: true },
  "panel-open": { glyph: PanelLeftOpen, mirror: true },
  external: { glyph: ExternalLink, mirror: true },
  expand: { glyph: Maximize2 },
  "zoom-in": { glyph: Plus },
  "zoom-out": { glyph: Minus },
  // Contact
  phone: { glyph: Phone },
  mail: { glyph: Mail },
  "mail-undeliverable": { glyph: MailX },
  whatsapp: { glyph: WhatsApp },
  linkedin: { glyph: LinkedIn },
  cv: { glyph: FileText },
  // Actions
  note: { glyph: StickyNote },
  "add-note": { glyph: CirclePlus },
  add: { glyph: Plus },
  edit: { glyph: Pencil },
  delete: { glyph: Trash },
  copy: { glyph: Copy },
  more: { glyph: Ellipsis },
  undo: { glyph: Undo2, mirror: true },
  reply: { glyph: Reply, mirror: true },
  send: { glyph: Send, mirror: true },
  logout: { glyph: LogOut, mirror: true },
  check: { glyph: Check },
  search: { glyph: Search },
  filter: { glyph: ListFilter },
  sort: { glyph: ArrowUpDown },
  star: { glyph: Star },
  drag: { glyph: GripVertical },
  download: { glyph: Download },
  upload: { glyph: Upload },
  show: { glyph: Eye },
  hide: { glyph: EyeOff },
  pause: { glyph: Pause },
  play: { glyph: Play },
  // Status
  info: { glyph: Info },
  alert: { glyph: CircleExclamationPoint },
  done: { glyph: CircleCheck },
  spinner: { glyph: LoaderCircle },
  clock: { glyph: Clock },
  calendar: { glyph: Calendar },
  location: { glyph: MapPin },
  account: { glyph: CircleUserRound },
  security: { glyph: ShieldCheck },
  key: { glyph: KeyRound },
  desktop: { glyph: Monitor },
  "phone-device": { glyph: Smartphone },
} as const satisfies Record<string, IconEntry>;

export type IconName = keyof typeof REGISTRY;
