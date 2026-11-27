import { useState, useEffect } from 'react';
import {
  Users, Plus, Search, Shield, ChefHat, CreditCard,
  ConciergeBell, Edit2, Trash2, UserCheck,
  UserX, Clock, Calendar, MoreVertical, KeyRound,
} from 'lucide-react';
import {
  subscribeToStaff, fetchAllStaff, addStaffMember, updateStaffMember,
  toggleStaffActive, deleteStaffMember, subscribeToTodayShifts,
} from '../services/staff.service';
import type { UserProfile, Shift } from '../lib/types';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  Dialog, DialogContent, DialogDescription,
  DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import toast from 'react-hot-toast';
import { useAuthStore } from '../store/authStore';

const ROLE_CONFIG: Record<string, { label: string; icon: typeof Shield; color: string; bg: string }> = {
  ADMIN:   { label: 'Admin',   icon: Shield,        color: '#f87171', bg: 'rgba(248,113,113,0.12)' },
  MANAGER: { label: 'Manager', icon: Shield,        color: '#a78bfa', bg: 'rgba(167,139,250,0.12)' },
  CASHIER: { label: 'Cashier', icon: CreditCard,    color: '#60a5fa', bg: 'rgba(96,165,250,0.12)' },
  WAITER:  { label: 'Waiter',  icon: ConciergeBell, color: '#4ade80', bg: 'rgba(74,222,128,0.12)' },
  KITCHEN: { label: 'Kitchen', icon: ChefHat,       color: '#fbbf24', bg: 'rgba(251,191,36,0.12)' },
};

const AVATAR_COLORS = ['#6366f1', '#ec4899', '#14b8a6', '#f97316', '#8b5cf6', '#ef4444', '#22c55e', '#3b82f6'];
function avatarColor(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

interface StaffFormData {
  name: string;
  email: string;
  role: UserProfile['role'];
  pin: string;
}

const EMPTY_FORM: StaffFormData = { name: '', email: '', role: 'WAITER', pin: '' };

export default function StaffPage() {
  const isAdmin = useAuthStore(s => s.profile?.role === 'ADMIN');
  const [staff, setStaff] = useState<UserProfile[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<UserProfile | null>(null);
  const [form, setForm] = useState<StaffFormData>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const unsub1 = subscribeToStaff(setStaff);
    const unsub2 = subscribeToTodayShifts(setShifts);
    let stopped = false;
    const refresh = () => { void fetchAllStaff().then(s => { if (!stopped) setStaff(s); }).catch(() => toast.error('Could not refresh staff list')); };
    window.addEventListener('staff:changed', refresh);
    return () => { stopped = true; unsub1(); unsub2(); window.removeEventListener('staff:changed', refresh); };
  }, []);

  const filtered = staff.filter(s =>
    s.name.toLowerCase().includes(search.toLowerCase()) ||
    s.email.toLowerCase().includes(search.toLowerCase()) ||
    s.role.toLowerCase().includes(search.toLowerCase())
  );

  const activeCount = staff.filter(s => s.isActive).length;

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setShowModal(true);
  };

  const openEdit = (member: UserProfile) => {
    setEditing(member);
    setForm({
      name: member.name,
      email: member.email,
      role: member.role,
      pin: '',
    });
    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setEditing(null);
    setForm(EMPTY_FORM);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) { toast.error('Name is required'); return; }
    if (!form.email.trim()) { toast.error('Email is required'); return; }

    setSaving(true);
    try {
      if (editing) {
        await updateStaffMember(editing.id, {
          name: form.name.trim(),
          role: form.role,
          pin: form.pin || undefined,
        });
        toast.success('Staff member updated');
      } else {
        await addStaffMember({
          name: form.name.trim(),
          email: form.email.trim(),
          role: form.role,
          pin: form.pin || undefined,
        });
        toast.success('Staff member added');
      }
      closeModal();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save staff member');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (member: UserProfile) => {
    try {
      await toggleStaffActive(member.id, !member.isActive);
      toast.success(member.isActive ? 'Staff deactivated' : 'Staff activated');
    } catch {
      toast.error('Failed to update status');
    }
  };

  const handleDelete = async (member: UserProfile) => {
    if (!confirm(`Delete ${member.name}? This cannot be undone.`)) return;
    try {
      await deleteStaffMember(member.id);
      toast.success('Staff member deleted');
    } catch {
      toast.error('Failed to delete');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Search & Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <Input
            placeholder="Search staff"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="pl-10 h-11 bg-card text-base rounded-xl border-border/80"
          />
        </div>

        <Button
          size="sm"
          onClick={openCreate}
          className="h-11 px-5 gap-2 font-semibold text-base bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl"
        >
          <Plus size={18} /> Add staff
        </Button>
      </div>

      {/* Staff Statistics Cards */}
      <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
        {[
          { label: 'All staff', value: staff.length },
          { label: 'Can log in', value: activeCount },
          { label: 'Working now', value: shifts.filter(s => !s.clockOut).length },
          { label: 'Switched off', value: staff.length - activeCount },
        ].map(s => (
          <Card key={s.label} className="border-border/80 bg-card shadow-none rounded-2xl">
            <CardContent className="p-5">
              <span className="text-sm text-muted-foreground block">{s.label}</span>
              <p className="text-3xl font-semibold tabular-nums text-foreground mt-1">{s.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Staff Cards Grid */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
        {filtered.map(member => {
          const roleCfg = ROLE_CONFIG[member.role] ?? ROLE_CONFIG.WAITER;
          const RoleIcon = roleCfg.icon;
          const bg = avatarColor(member.name);
          return (
            <Card
              key={member.id}
              className={`min-w-0 border-border/70 bg-card hover:border-primary/40 transition-colors group flex flex-col justify-between ${
                !member.isActive ? 'opacity-60' : ''
              }`}
            >
              <CardContent className="p-4 space-y-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar className="h-11 w-11 shrink-0 text-white font-bold text-sm shadow-xs" style={{ backgroundColor: bg }}>
                      <AvatarFallback className="text-white" style={{ backgroundColor: bg }}>
                        {member.name.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <h4 title={member.name} className="text-base font-semibold text-foreground truncate">{member.name}</h4>
                      <p title={member.email} className="text-sm text-muted-foreground truncate">{member.email}</p>
                    </div>
                  </div>

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button aria-label={`Options for ${member.name}`} disabled={!isAdmin && ['ADMIN', 'MANAGER'].includes(member.role)} variant="ghost" size="icon" className="h-11 w-11 shrink-0 text-muted-foreground hover:text-foreground">
                        <MoreVertical size={18} />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                      <DropdownMenuItem onClick={() => openEdit(member)} className="text-base py-2.5 cursor-pointer">
                        <Edit2 size={16} className="mr-2" /> Edit
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => handleToggleActive(member)} className="text-base py-2.5 cursor-pointer">
                        {member.isActive ? (
                          <>
                            <UserX size={16} className="mr-2" /> Stop login
                          </>
                        ) : (
                          <>
                            <UserCheck size={16} className="mr-2" /> Allow login
                          </>
                        )}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => handleDelete(member)}
                        className="text-base py-2.5 text-destructive focus:text-destructive cursor-pointer"
                      >
                        <Trash2 size={16} className="mr-2" /> Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-border/40">
                  <Badge
                    variant="outline"
                    className="gap-1.5 text-sm font-medium border-none bg-muted text-foreground"
                  >
                    <RoleIcon size={14} className="text-muted-foreground" /> {roleCfg.label}
                  </Badge>

                  <Badge
                    variant={member.isActive ? 'default' : 'secondary'}
                    className={`text-sm font-medium ${
                      member.isActive
                        ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/20 border-none'
                        : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {member.isActive ? 'Can log in' : 'Login stopped'}
                  </Badge>
                </div>
              </CardContent>

              <div className="px-4 py-3 bg-muted/20 border-t border-border/50 text-sm text-muted-foreground flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Calendar size={14} />
                  {member.createdAt ? `Added ${new Date(member.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : 'Added'}
                </span>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Staff Create / Edit Dialog */}
      <Dialog open={showModal} onOpenChange={v => !v && closeModal()}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit Staff Member' : 'Add New Staff'}</DialogTitle>
            <DialogDescription>
              Assign role, system access, and terminal login PIN.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">Full Name *</label>
              <Input
                value={form.name}
                onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                placeholder="e.g. John Doe"
                required
                autoFocus
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">Email Address *</label>
              <Input
                type="email"
                value={form.email}
                onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
                placeholder="john@restaurant.com"
                required
                disabled={!!editing}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">Role *</label>
              <select
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={form.role}
                onChange={e => setForm(f => ({ ...f, role: e.target.value as UserProfile['role'] }))}
              >
                <option value="WAITER">Waiter</option>
                <option value="CASHIER">Cashier</option>
                <option value="KITCHEN">Kitchen Staff</option>
                {isAdmin && <option value="MANAGER">Manager</option>}
                {isAdmin && <option value="ADMIN">Admin</option>}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">Terminal PIN (4 Digits)</label>
              <div className="relative">
                <KeyRound size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="password"
                  maxLength={4}
                  value={form.pin}
                  onChange={e => setForm(f => ({ ...f, pin: e.target.value }))}
                  placeholder={editing ? 'Leave blank to keep current' : '4-digit PIN'}
                  className="pl-9 tabular-nums"
                />
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={closeModal}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Staff'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
