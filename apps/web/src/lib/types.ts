// ── User ───────────────────────────────────────────────────────────────────
export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: 'ADMIN' | 'MANAGER' | 'CASHIER' | 'WAITER' | 'KITCHEN';
  pin?: string;
  isActive: boolean;
  avatarUrl?: string;
  createdAt: string;
  updatedAt: string;
}

// ── Menu ───────────────────────────────────────────────────────────────────
export interface KitchenStation {
  id: string;
  name: string;
  description?: string;
  color: string;
  isActive: boolean;
  displayOrder: number;
  _count?: { menuItems: number };
  createdAt: string;
  updatedAt: string;
}

export interface MenuCategory {
  id: string;
  name: string;
  icon?: string;
  displayOrder: number;
  isActive: boolean;
  _count?: { items: number };
  createdAt: string;
  updatedAt: string;
}

export interface MenuItem {
  id: string;
  categoryId: string;
  categoryName?: string;
  name: string;
  description?: string;
  price: number;
  isVariablePrice?: boolean;
  dailyPrice?: number | null;
  dayPrices?: Record<string, number> | null;
  dailyPriceDate?: string | null;
  effectivePrice?: number;
  todayDefaultPrice?: number;
  isOverriddenToday?: boolean;
  kitchenStationId?: string | null;
  kitchenStation?: { id: string; name: string; color: string } | null;
  imageUrl?: string;
  isAvailable: boolean;
  isVeg: boolean;
  /** Plates cooked and still unsold; null until cooking is first recorded. */
  portions?: number | null;
  /** plate, piece or count (nos). */
  stockUnit?: string;
  /** Made fresh per order, so it is always sellable without recording cooking. */
  madeToOrder?: boolean;
  /** On the order screen: READY, MADE_TO_ORDER or LEFTOVER (from an earlier meal). */
  section?: 'READY' | 'MADE_TO_ORDER' | 'LEFTOVER';
  /** Time of the latest cooking batch. */
  cookedAt?: string | null;
  preparationTime: number;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
}

// ── Table ──────────────────────────────────────────────────────────────────
export interface Table {
  id: string;
  name: string;
  capacity: number;
  status: 'AVAILABLE' | 'OCCUPIED' | 'RESERVED' | 'CLEANING';
  floorSection?: string;
  posX?: number;
  posY?: number;
  currentOrderId?: string;
  createdAt: string;
  updatedAt: string;
}

// ── Order ──────────────────────────────────────────────────────────────────
export interface OrderItem {
  id: string;
  menuItemId: string;
  menuItemName: string;
  /** Packed to take away, even on a dine-in bill. */
  isParcel?: boolean;
  kitchenStationId?: string | null;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  status: 'PENDING' | 'PREPARING' | 'READY' | 'SERVED' | 'CANCELLED';
  note?: string;
  seatNumber?: number | null;
  isPaid?: boolean;
  paidAt?: string | null;
}

export interface Order {
  seatNumbers?: number[];
  payment?: Payment | null;
  id: string;
  orderNumber: number;
  tableId?: string;
  tableName?: string;
  userId: string;
  userName: string;
  type: 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY';
  status: 'PENDING' | 'CONFIRMED' | 'PREPARING' | 'READY' | 'SERVED' | 'COMPLETED' | 'CANCELLED' | 'VOIDED';
  customerName?: string;
  customerPhone?: string | null;
  note?: string;
  items: OrderItem[];
  subtotal: number;
  taxRate: number;
  taxAmount: number;
  discountAmount: number;
  extraCharges: number;
  extraChargesDetail?: Array<{ label: string; amount: number; isPercent: boolean; originalRate: number }>;
  totalAmount: number;
  createdAt: string;
  updatedAt: string;
}

// ── Payment ────────────────────────────────────────────────────────────────
export interface Payment {
  id: string;
  orderId: string;
  orderNumber: number;
  method: 'CASH' | 'CARD' | 'UPI' | 'WALLET' | 'SPLIT';
  amount: number;
  tip: number;
  change?: number;
  status: 'PENDING' | 'COMPLETED' | 'REFUNDED';
  reference?: string;
  createdAt: string;
}


// ── Shift ──────────────────────────────────────────────────────────────────
export interface Shift {
  id: string;
  userId: string;
  userName: string;
  clockIn: string;
  clockOut?: string;
  date: string;
  note?: string;
}

// ── Auth ───────────────────────────────────────────────────────────────────
export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    name: string;
    email: string;
    role: UserProfile['role'];
  };
}
