import type { Module, Trade } from '../core/schema';
import type { RecType } from '../core/id';
export const TRADES: { key: Trade; label: string }[] = [
  { key: 'construction', label: 'Construction' }, { key: 'carpentry', label: 'Carpentry' }, { key: 'furniture', label: 'Furniture' }, { key: 'homeReno', label: 'Home renovation' },
  { key: 'officeReno', label: 'Office renovation' }, { key: 'interior', label: 'Interior design' }, { key: 'general', label: 'General contractor' }, { key: 'mixed', label: 'Mixed' },
];
/** Folder key → English label. Keys are the stable identity; labels are translated on screen. */
export const FOLDERS: Record<string, string[]> = {
  construction: ['Plans', 'Elevations', 'Structural sheets', 'Foundations', 'Concrete', 'Steel', 'Masonry', 'Plaster', 'Flooring', 'Electrical', 'Plumbing', 'Finishes', 'Site visits', 'Approvals'],
  furniture: ['Sofas', 'Beds', 'Chairs', 'Tables', 'Doors', 'Wardrobes', 'Kitchens', 'Cabinets', 'Shelves', 'Wood', 'Fabrics', 'Foam', 'Polish', 'Hardware', 'Cut lists', 'Delivery'],
  renovation: ['Before', 'Demolition', 'Repairs', 'Ceilings', 'Wall finish', 'Lighting', 'Floors', 'Bathrooms', 'Kitchen', 'Installation', 'Progress', 'After'],
  shared: ['Instructions', 'Measurements', 'Design options', 'Materials', 'Suppliers', 'Orders', 'Quotes', 'Receipts', 'Handover'],
};
export const GROUPS_FOR: Record<Trade, string[]> = {
  construction: ['construction', 'shared'], carpentry: ['furniture', 'shared'], furniture: ['furniture', 'shared'], homeReno: ['renovation', 'shared'], officeReno: ['renovation', 'shared'], interior: ['renovation', 'furniture', 'shared'],
  general: ['construction', 'renovation', 'shared'], mixed: ['construction', 'furniture', 'renovation', 'shared'],
};
export const MODULES: { key: Module; label: string }[] = [
  { key: 'drawings', label: 'Drawings' }, { key: 'designs', label: 'Designs' }, { key: 'materials', label: 'Materials and suppliers' }, { key: 'orders', label: 'Orders and deliveries' }, { key: 'estimating', label: 'Estimates, BOQ and quotations' },
  { key: 'workshop', label: 'Cutting lists and sheet layouts' }, { key: 'money', label: 'Payments and expenses' }, { key: 'diary', label: 'Site diary' }, { key: 'presentation', label: 'Client view and before/after' },
];
const off = (...m: Module[]) => Object.fromEntries(MODULES.map((x) => [x.key, !m.includes(x.key)])) as Record<Module, boolean>;
export const MODULES_FOR: Record<Trade, Record<Module, boolean>> = { construction: off('workshop'), carpentry: off(), furniture: off('diary'), homeReno: off('workshop'), officeReno: off('workshop'), interior: off('workshop'), general: off('workshop'), mixed: off() };
/** Fixed ids so that every installation seeds the same folder records and a merge never duplicates them. */
export function folderId(group: string, i: number): string { const g = Object.keys(FOLDERS).indexOf(group); return `fld_${String(g).padStart(4, '0')}${String(i).padStart(16, '0')}`; }
export const CATEGORIES = ['Cement', 'Steel', 'Bricks', 'Blocks', 'Aggregate', 'Sand', 'Tile', 'Stone', 'Paint', 'Pipes', 'Cable', 'Glass', 'Aluminum', 'Timber', 'Plywood', 'MDF', 'HDF', 'Laminates', 'Veneer', 'Foam', 'Upholstery', 'Adhesive', 'Hinges', 'Runners', 'Handles'];
export const TYPE_LABEL: Record<RecType, string> = {
  settings: 'Settings', project: 'Project', zone: 'Room or zone', folder: 'Folder', party: 'Contact', clip: 'Clip', link: 'Placement', privateNote: 'Private note', history: 'Earlier version', clash: 'Changed on both devices', design: 'Design', annotation: 'Marked-up photo', drawing: 'Drawing', drawingRev: 'Drawing revision',
  measurement: 'Measurement', measurementRev: 'Measurement revision', order: 'Order', flag: 'Review flag', decision: 'Decision', material: 'Material', rate: 'Price observation', estimate: 'Estimate', boq: 'BOQ', boqRev: 'Issued BOQ', quote: 'Quotation', quoteRev: 'Issued quotation', change: 'Scope change', txn: 'Payment or cost',
  delivery: 'Delivery', visit: 'Site visit', cutlist: 'Cutting list', cutlistRev: 'Issued cutting list', layout: 'Sheet layout', task: 'Reminder', savedFilter: 'Saved filter', pair: 'Before and after', issuedDoc: 'Issued document', clientView: 'Client selection', employee: 'Employee', attendance: 'Attendance', wagePay: 'Wage payment', tomb: 'Deletion marker',
};
