"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Download,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Users,
  Wallet,
  AlertCircle,
  Image as ImageIcon,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { PhotoLightbox } from "@/components/ui/photo-lightbox";
import { ConfirmDialog, type ConfirmState } from "@/components/ui/confirm-dialog";
import { AdminBranchesTab, type BranchItem as Branch } from "@/components/admin-branches-tab";
import {
  formatRupiah,
  formatWibDateShort,
  formatWibTime,
  getMonthRangeWib,
  getWeeklyPayPeriodWib,
  WEEKDAY_LABELS_ID,
} from "@/lib/utils";

type AdminTab = "absensi" | "laporan" | "payroll" | "cabang" | "tim";

interface Employee {
  id: number;
  fullName: string;
  position: string;
  branchId: number | null;
  branchName: string | null;
  baseSalary: number;
  overtimeRate: number;
  isActive: boolean;
}

interface Mandor {
  id: number;
  username: string;
  fullName: string;
  branchId: number | null;
  branchName: string | null;
  baseSalary: number;
  overtimeRate: number;
  isActive: boolean;
}

interface Attendance {
  id: number;
  subjectType: "EMPLOYEE" | "MANDOR";
  employeeName: string | null;
  employeePosition: string | null;
  mandorName: string;
  branchName: string;
  date: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  overtimeHours: number;
  isHalfDay?: boolean;
  photoUrl: string;
  checkOutPhotoUrl: string | null;
  photoPurgeAt: string | null;
  notes: string;
}

interface DailyReport {
  id: number;
  mandorName: string;
  branchName: string;
  reportDate: string;
  summary: string;
  issues: string;
  photoUrl: string | null;
  photoPurgeAt: string | null;
}

interface PayrollItem {
  subjectType: "EMPLOYEE" | "MANDOR";
  subjectId: number;
  subjectName: string;
  positionOrRole: string;
  totalDays: number;
  totalOvertimeHours: number;
  baseRate: number;
  overtimeRate: number;
  allowance: number;
  deduction: number;
  debtBalance: number;
  debtInstallment: number;
  debtDeduction: number;
  totalSalary: number;
  status: "DRAFT" | "LOCKED";
  lockedAt: string | null;
}

interface DebtItem {
  id: number;
  subjectType: "EMPLOYEE" | "MANDOR";
  subjectId: number;
  subjectName: string;
  subjectRole: string;
  amount: number;
  remainingAmount: number;
  tenor: number;
  remainingTenor: number;
  notes: string;
  status: "OPEN" | "PAID";
  createdAt: string;
  paidAt: string | null;
}

interface UnexportedPaydayAlert {
  periodStart: string;
  periodEnd: string;
  isTodayPayday: boolean;
  unexportedEmployees: number;
  unexportedMandors: number;
}

const EMPLOYEE_ROLES = ["Pekerja", "Kepala Tukang", "Tukang"] as const;
type MemberRole = (typeof EMPLOYEE_ROLES)[number] | "MANDOR";

export function AdminApp({
  adminName,
  objectStorageConfigured,
}: {
  adminName: string;
  objectStorageConfigured: boolean;
}) {
  const router = useRouter();
  const defaultRange = getMonthRangeWib();

  const [tab, setTab] = useState<AdminTab>("absensi");
  const [startDate, setStartDate] = useState(defaultRange.start);
  const [endDate, setEndDate] = useState(defaultRange.end);
  const [branchFilter, setBranchFilter] = useState("ALL");
  const [subjectFilter, setSubjectFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  const [branches, setBranches] = useState<Branch[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [mandors, setMandors] = useState<Mandor[]>([]);
  const [attendances, setAttendances] = useState<Attendance[]>([]);
  const [reports, setReports] = useState<DailyReport[]>([]);
  const [payrollItems, setPayrollItems] = useState<PayrollItem[]>([]);
  const [payrollLocked, setPayrollLocked] = useState(false);
  const [adjustments, setAdjustments] = useState<
    Record<string, { allowance: number; deduction: number }>
  >({});
  const [paydayWeekday, setPaydayWeekday] = useState<number>(4); // 4 = Kamis
  const [weekOffset, setWeekOffset] = useState<number>(0);
  const [savingPayday, setSavingPayday] = useState(false);

  const [debts, setDebts] = useState<DebtItem[]>([]);
  const [debtTarget, setDebtTarget] = useState<string>("");
  const [debtAmount, setDebtAmount] = useState<string>("");
  const [debtTenor, setDebtTenor] = useState<string>("1");
  const [debtNotes, setDebtNotes] = useState<string>("");
  const [savingDebt, setSavingDebt] = useState(false);
  const [deletingDebtId, setDeletingDebtId] = useState<number | null>(null);
  const [settlingDebt, setSettlingDebt] = useState<DebtItem | null>(null);
  const [settlingMode, setSettlingMode] = useState<"OUTSIDE_PAYROLL" | "PAYROLL" | null>(null);
  const [unexportedAlerts, setUnexportedAlerts] = useState<UnexportedPaydayAlert[]>([]);

  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);

  // Forms
  const memberFormRef = useRef<HTMLDivElement | null>(null);
  const memberNameInputRef = useRef<HTMLInputElement | null>(null);
  const [memberRole, setMemberRole] = useState<MemberRole>("Pekerja");
  const [editingMember, setEditingMember] = useState<{
    role: "EMPLOYEE" | "MANDOR";
    id: number;
  } | null>(null);
  const [memberName, setMemberName] = useState("");
  const [memberUsername, setMemberUsername] = useState("");
  const [memberPassword, setMemberPassword] = useState("");
  const [memberBranchId, setMemberBranchId] = useState("");
  const [memberSalary, setMemberSalary] = useState("150000");
  const [memberOvertime, setMemberOvertime] = useState("25000");
  const [savingMember, setSavingMember] = useState(false);
  const [deletingEmployeeId, setDeletingEmployeeId] = useState<number | null>(null);
  const [deletingMandorId, setDeletingMandorId] = useState<number | null>(null);
  const [deletingAttendanceId, setDeletingAttendanceId] = useState<number | null>(null);

  async function loadMasterData() {
    const [bRes, eRes, mRes, dRes, statusRes] = await Promise.all([
      fetch("/api/branches"),
      fetch("/api/employees"),
      fetch("/api/mandors"),
      fetch("/api/debts"),
      fetch("/api/payroll/status"),
    ]);
    if (bRes.ok) {
      const d = await bRes.json();
      setBranches(d.branches || []);
      if (!memberBranchId && d.branches?.length > 0) {
        const firstActive = d.branches.find((b: Branch) => b.isActive) || d.branches[0];
        if (firstActive) setMemberBranchId(String(firstActive.id));
      }
    }
    if (eRes.ok) {
      const d = await eRes.json();
      setEmployees(d.employees || []);
    }
    if (mRes.ok) {
      const d = await mRes.json();
      setMandors(d.mandors || []);
    }
    if (dRes.ok) {
      const d = await dRes.json();
      setDebts(d.debts || []);
    }
    if (statusRes.ok) {
      const d = await statusRes.json();
      if (typeof d.paydayWeekday === "number") {
        setPaydayWeekday(d.paydayWeekday);
      }
      setUnexportedAlerts(d.alerts || []);
    }
  }

  async function loadOperationalData() {
    setLoading(true);
    try {
      const attParams = new URLSearchParams({
        startDate,
        endDate,
        branchId: branchFilter,
      });
      if (subjectFilter !== "ALL") attParams.set("subjectType", subjectFilter);
      if (searchQuery.trim()) attParams.set("search", searchQuery.trim());

      const repParams = new URLSearchParams({
        startDate,
        endDate,
        branchId: branchFilter,
      });

      const payParams = new URLSearchParams({ startDate, endDate });

      const [aRes, rRes, pRes] = await Promise.all([
        fetch(`/api/attendances?${attParams.toString()}`),
        fetch(`/api/reports?${repParams.toString()}`),
        fetch(`/api/payroll?${payParams.toString()}`),
      ]);

      if (aRes.ok) {
        const d = await aRes.json();
        setAttendances(d.attendances || []);
      }
      if (rRes.ok) {
        const d = await rRes.json();
        setReports(d.reports || []);
      }
      if (pRes.ok) {
        const d = await pRes.json();
        setPayrollItems(d.items || []);
        setPayrollLocked(Boolean(d.isLocked));
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadMasterData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    loadOperationalData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startDate, endDate, branchFilter, subjectFilter]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  function resetMemberForm(nextRole: MemberRole = memberRole) {
    setEditingMember(null);
    setMemberRole(nextRole);
    setMemberName("");
    setMemberUsername("");
    setMemberPassword("");
    setMemberSalary(nextRole === "MANDOR" ? "200000" : "150000");
    setMemberOvertime(nextRole === "MANDOR" ? "30000" : "25000");
  }

  function handleRoleChange(nextRole: MemberRole) {
    if (editingMember?.role === "MANDOR") return;
    if (editingMember?.role === "EMPLOYEE" && nextRole === "MANDOR") return;
    setMemberRole(nextRole);
    if (!editingMember) {
      setMemberSalary(nextRole === "MANDOR" ? "200000" : "150000");
      setMemberOvertime(nextRole === "MANDOR" ? "30000" : "25000");
    }
  }

  function handleStartEditEmployee(emp: Employee) {
    setNotice(null);
    const matchedRole = EMPLOYEE_ROLES.find(
      (r) => r.toLowerCase() === (emp.position || "").trim().toLowerCase()
    );
    setEditingMember({ role: "EMPLOYEE", id: emp.id });
    setMemberRole(matchedRole ?? "Pekerja");
    setMemberName(emp.fullName);
    setMemberBranchId(emp.branchId ? String(emp.branchId) : "");
    setMemberSalary(String(emp.baseSalary));
    setMemberOvertime(String(emp.overtimeRate));
    requestAnimationFrame(() => {
      memberFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      memberNameInputRef.current?.focus();
    });
  }

  function handleStartEditMandor(m: Mandor) {
    setNotice(null);
    setEditingMember({ role: "MANDOR", id: m.id });
    setMemberRole("MANDOR");
    setMemberName(m.fullName);
    setMemberUsername(m.username);
    setMemberPassword("");
    setMemberBranchId(m.branchId ? String(m.branchId) : "");
    setMemberSalary(String(m.baseSalary));
    setMemberOvertime(String(m.overtimeRate));
    requestAnimationFrame(() => {
      memberFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      memberNameInputRef.current?.focus();
    });
  }

  async function handleSaveMember(e: React.FormEvent) {
    e.preventDefault();
    if (savingMember) return;
    setNotice(null);
    setSavingMember(true);
    const isEditing = editingMember !== null;
    const isMandor = editingMember
      ? editingMember.role === "MANDOR"
      : memberRole === "MANDOR";
    const endpoint = isMandor ? "/api/mandors" : "/api/employees";
    const employeePosition = memberRole === "MANDOR" ? "Pekerja" : memberRole;

    const payload = isMandor
      ? isEditing
        ? {
            id: editingMember.id,
            fullName: memberName,
            username: memberUsername,
            branchId: Number(memberBranchId),
            baseSalary: Number(memberSalary),
            overtimeRate: Number(memberOvertime),
            ...(memberPassword.trim() ? { newPassword: memberPassword } : {}),
          }
        : {
            fullName: memberName,
            username: memberUsername,
            password: memberPassword,
            branchId: Number(memberBranchId),
            baseSalary: Number(memberSalary),
            overtimeRate: Number(memberOvertime),
          }
      : isEditing
      ? {
          id: editingMember.id,
          fullName: memberName,
          position: employeePosition,
          branchId: Number(memberBranchId),
          baseSalary: Number(memberSalary),
          overtimeRate: Number(memberOvertime),
        }
      : {
          fullName: memberName,
          position: employeePosition,
          branchId: Number(memberBranchId),
          baseSalary: Number(memberSalary),
          overtimeRate: Number(memberOvertime),
        };

    try {
      const res = await fetch(endpoint, {
        method: isEditing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({
          type: "err",
          text: d.error || "Gagal menyimpan data anggota.",
        });
        return;
      }
      resetMemberForm(isMandor ? "MANDOR" : employeePosition);
      setNotice({
        type: "ok",
        text: isEditing
          ? `Data ${isMandor ? "Mandor" : "Karyawan"} berhasil diperbarui.`
          : isMandor
          ? "Akun Mandor baru siap digunakan login."
          : "Karyawan berhasil ditambahkan.",
      });
      await loadMasterData();
    } catch {
      setNotice({ type: "err", text: "Koneksi gagal saat menyimpan data." });
    } finally {
      setSavingMember(false);
    }
  }

  async function handleToggleEmployee(emp: Employee) {
    await fetch("/api/employees", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: emp.id, isActive: !emp.isActive }),
    });
    await loadMasterData();
  }

  function handleDeleteEmployee(emp: Employee) {
    if (deletingEmployeeId !== null) return;
    setConfirmState({
      title: "Hapus Karyawan?",
      message: `Hapus karyawan "${emp.fullName}" dari daftar? Riwayat absensi yang sudah tercatat akan tetap tersimpan.`,
      confirmLabel: "Hapus Karyawan",
      destructive: true,
      onConfirm: async () => {
        setNotice(null);
        setDeletingEmployeeId(emp.id);
        try {
          const res = await fetch(`/api/employees?id=${emp.id}`, {
            method: "DELETE",
          });
          const d = await res.json();
          if (!res.ok) {
            setNotice({ type: "err", text: d.error || "Gagal menghapus karyawan." });
            return;
          }
          if (editingMember?.role === "EMPLOYEE" && editingMember.id === emp.id) {
            resetMemberForm("Pekerja");
          }
          setNotice({ type: "ok", text: `Karyawan "${emp.fullName}" berhasil dihapus.` });
          await loadMasterData();
        } catch {
          setNotice({ type: "err", text: "Koneksi gagal saat menghapus karyawan." });
        } finally {
          setDeletingEmployeeId(null);
        }
      },
    });
  }

  function handleDeleteMandor(m: Mandor) {
    if (deletingMandorId !== null) return;
    setConfirmState({
      title: "Hapus Akun Mandor?",
      message: `Hapus mandor "${m.fullName}" (@${m.username}) dari daftar? Akun akan dinonaktifkan, username bisa dipakai ulang, dan riwayat absensi yang sudah tercatat tetap tersimpan.`,
      confirmLabel: "Hapus Mandor",
      destructive: true,
      onConfirm: async () => {
        setNotice(null);
        setDeletingMandorId(m.id);
        try {
          const res = await fetch(`/api/mandors?id=${m.id}`, {
            method: "DELETE",
          });
          const d = await res.json();
          if (!res.ok) {
            setNotice({ type: "err", text: d.error || "Gagal menghapus mandor." });
            return;
          }
          if (editingMember?.role === "MANDOR" && editingMember.id === m.id) {
            resetMemberForm("Pekerja");
          }
          setNotice({ type: "ok", text: `Mandor "${m.fullName}" berhasil dihapus.` });
          await loadMasterData();
        } catch {
          setNotice({ type: "err", text: "Koneksi gagal saat menghapus mandor." });
        } finally {
          setDeletingMandorId(null);
        }
      },
    });
  }

  function handleDeleteAttendance(att: Attendance) {
    if (deletingAttendanceId !== null) return;
    const personName = att.subjectType === "EMPLOYEE" ? att.employeeName || "Karyawan" : att.mandorName;
    setConfirmState({
      title: "Hapus Data Absensi?",
      message: `Hapus catatan absensi "${personName}" pada ${formatWibDateShort(att.date)} beserta fotonya? Data yang dihapus tidak dapat dikembalikan.`,
      confirmLabel: "Hapus Absensi",
      destructive: true,
      onConfirm: async () => {
        setNotice(null);
        setDeletingAttendanceId(att.id);
        try {
          const res = await fetch(`/api/attendances?id=${att.id}`, {
            method: "DELETE",
          });
          const d = await res.json();
          if (!res.ok) {
            setNotice({ type: "err", text: d.error || "Gagal menghapus data absensi." });
            return;
          }
          setNotice({ type: "ok", text: `Absensi "${personName}" berhasil dihapus.` });
          await loadOperationalData();
        } catch {
          setNotice({ type: "err", text: "Koneksi gagal saat menghapus absensi." });
        } finally {
          setDeletingAttendanceId(null);
        }
      },
    });
  }

  async function handleToggleMandor(m: Mandor) {
    await fetch("/api/mandors", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: m.id, isActive: !m.isActive }),
    });
    await loadMasterData();
  }

  async function handleChangeMandorBranch(m: Mandor, newBranchId: number) {
    await fetch("/api/mandors", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: m.id, branchId: newBranchId }),
    });
    setNotice({
      type: "ok",
      text: `Cabang tugas ${m.fullName} diperbarui. Riwayat absensi lama tetap tersimpan di cabang sebelumnya.`,
    });
    await loadMasterData();
  }

  function applyWeeklyPeriod(weekday: number, offset: number) {
    const range = getWeeklyPayPeriodWib(weekday, offset);
    setWeekOffset(offset);
    setStartDate(range.start);
    setEndDate(range.end);
  }

  async function handleChangePaydayWeekday(nextWeekday: number) {
    setPaydayWeekday(nextWeekday);
    applyWeeklyPeriod(nextWeekday, 0);
    setSavingPayday(true);
    try {
      const res = await fetch("/api/payroll/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paydayWeekday: nextWeekday }),
      });
      if (res.ok) {
        setNotice({
          type: "ok",
          text: `Jadwal gajian mingguan diatur setiap hari ${WEEKDAY_LABELS_ID[nextWeekday]}.`,
        });
      }
    } finally {
      setSavingPayday(false);
    }
  }

  async function handleAddDebt(e: React.FormEvent) {
    e.preventDefault();
    if (savingDebt || !debtTarget) return;
    const [subjectType, idStr] = debtTarget.split(":");
    const subjectId = Number(idStr);
    const amount = Number(debtAmount);
    const tenor = Math.floor(Number(debtTenor) || 0);
    if (!subjectId || !amount || amount <= 0 || tenor < 1 || tenor > 52) {
      setNotice({
        type: "err",
        text: "Pilih penerima, masukkan nominal bon, dan tenor antara 1 sampai 52 kali gajian.",
      });
      return;
    }

    setNotice(null);
    setSavingDebt(true);
    try {
      const res = await fetch("/api/debts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectType,
          subjectId,
          amount,
          tenor,
          notes: debtNotes,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: "err", text: d.error || "Gagal menambahkan bon/hutang." });
        return;
      }
      setDebtAmount("");
      setDebtTenor("1");
      setDebtNotes("");
      setNotice({
        type: "ok",
        text:
          tenor > 1
            ? `Bon/hutang berhasil dicatat dengan tenor ${tenor}x gajian.`
            : "Bon/hutang berhasil dicatat dan langsung memotong estimasi gaji periode aktif.",
      });
      await Promise.all([loadMasterData(), loadOperationalData()]);
    } catch {
      setNotice({ type: "err", text: "Koneksi gagal saat menyimpan bon/hutang." });
    } finally {
      setSavingDebt(false);
    }
  }

  async function handleSettleDebt(
    debt: DebtItem,
    mode: "OUTSIDE_PAYROLL" | "PAYROLL"
  ) {
    if (settlingMode !== null) return;
    setNotice(null);
    setSettlingMode(mode);
    try {
      const res = await fetch("/api/debts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: debt.id, mode }),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: "err", text: d.error || "Gagal melunasi bon." });
        return;
      }
      setSettlingDebt(null);
      setNotice({
        type: "ok",
        text:
          mode === "OUTSIDE_PAYROLL"
            ? `Bon ${debt.subjectName} telah ditandai lunas (bayar di luar gaji).`
            : `Sisa tenor bon ${debt.subjectName} diubah ke 1x gajian agar langsung dipotong penuh dari gaji periode ini.`,
      });
      await Promise.all([loadMasterData(), loadOperationalData()]);
    } catch {
      setNotice({ type: "err", text: "Koneksi gagal saat melunasi bon." });
    } finally {
      setSettlingMode(null);
    }
  }

  function handleDeleteDebt(debt: DebtItem) {
    if (deletingDebtId !== null) return;
    setConfirmState({
      title: "Hapus Catatan Bon?",
      message: `Hapus bon ${debt.subjectName} sebesar ${formatRupiah(debt.amount)}?`,
      confirmLabel: "Hapus Bon",
      destructive: true,
      onConfirm: async () => {
        setNotice(null);
        setDeletingDebtId(debt.id);
        try {
          const res = await fetch(`/api/debts?id=${debt.id}`, { method: "DELETE" });
          const d = await res.json();
          if (!res.ok) {
            setNotice({ type: "err", text: d.error || "Gagal menghapus bon." });
            return;
          }
          setNotice({ type: "ok", text: `Bon ${debt.subjectName} berhasil dihapus.` });
          await Promise.all([loadMasterData(), loadOperationalData()]);
        } catch {
          setNotice({ type: "err", text: "Koneksi gagal saat menghapus bon." });
        } finally {
          setDeletingDebtId(null);
        }
      },
    });
  }

  function exportUrlForPeriod(
    type: "employee_attendance" | "mandor_attendance" | "daily_reports",
    format: "xlsx" | "csv",
    fromDate: string,
    toDate: string,
    branch: string = "ALL"
  ) {
    const qs = new URLSearchParams({
      type,
      format,
      startDate: fromDate,
      endDate: toDate,
      branchId: branch,
    });
    return `/api/export?${qs.toString()}`;
  }

  function exportUrl(type: "employee_attendance" | "mandor_attendance" | "daily_reports", format: "xlsx" | "csv") {
    return exportUrlForPeriod(type, format, startDate, endDate, branchFilter);
  }

  const totalPayrollAmount = payrollItems.reduce((sum, item) => {
    if (payrollLocked) return sum + item.totalSalary;
    const key = `${item.subjectType}:${item.subjectId}`;
    const adj = adjustments[key] || { allowance: 0, deduction: 0 };
    const grossWithAllowance = Math.round(
      item.totalDays * item.baseRate +
        item.totalOvertimeHours * item.overtimeRate +
        adj.allowance
    );
    const availableForDebt = Math.max(0, grossWithAllowance - adj.deduction);
    const debtCut = Math.min(availableForDebt, item.debtInstallment);
    const net = Math.max(0, grossWithAllowance - adj.deduction - debtCut);
    return sum + net;
  }, 0);

  const navItems: { id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: "absensi", label: "Absensi", icon: CalendarDays },
    { id: "laporan", label: "Laporan Harian", icon: ClipboardList },
    { id: "payroll", label: "Payroll", icon: Wallet },
    { id: "cabang", label: "Cabang", icon: Building2 },
    { id: "tim", label: "Karyawan & Mandor", icon: Users },
  ];

  return (
    <div className="min-h-dvh bg-background pb-10">
      <header className="sticky top-0 z-20 border-b border-border bg-card">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <img
              src="/logo.png"
              alt="Logo Presensi"
              width={36}
              height={36}
              className="h-9 w-9 shrink-0 rounded-lg border border-border bg-white p-0.5 object-contain"
            />
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold tracking-tight text-foreground">
                Panel Admin Presensi
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>{adminName}</span>
                <Badge variant={objectStorageConfigured ? "default" : "warning"}>
                  {objectStorageConfigured
                    ? "Neon Object Storage Aktif"
                    : "Object Storage Belum Diatur"}
                </Badge>
              </div>
            </div>
          </div>
          <Button variant="outline" size="sm" className="shrink-0" onClick={handleLogout}>
            <LogOut className="h-4 w-4" />
            Keluar
          </Button>
        </div>

        <div className="mx-auto max-w-6xl overflow-x-auto px-4">
          <div className="flex gap-1 border-t border-border/60 py-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => {
                    setTab(item.id);
                    setNotice(null);
                    if (item.id === "payroll") {
                      applyWeeklyPeriod(paydayWeekday, 0);
                    }
                  }}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer ${
                    active
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pt-5 space-y-5">
        {unexportedAlerts.length > 0 && (
          <div
            role="alert"
            className="space-y-2 rounded-xl border border-warning-border bg-warning-bg p-4 text-sm text-warning"
          >
            {unexportedAlerts.map((al) => (
              <div
                key={`${al.periodStart}:${al.periodEnd}`}
                className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="font-semibold">
                      {al.isTodayPayday
                        ? `Hari ini akhir periode gajian (${formatWibDateShort(al.periodStart)} – ${formatWibDateShort(al.periodEnd)}).`
                        : `Periode gajian ${formatWibDateShort(al.periodStart)} – ${formatWibDateShort(al.periodEnd)} sudah berakhir.`}
                    </p>
                    <p className="text-xs opacity-90">
                      Data absensi periode ini belum di-export ke Excel (
                      {al.unexportedEmployees > 0
                        ? `${al.unexportedEmployees} absen karyawan`
                        : ""}
                      {al.unexportedEmployees > 0 && al.unexportedMandors > 0 ? ", " : ""}
                      {al.unexportedMandors > 0
                        ? `${al.unexportedMandors} absen mandor`
                        : ""}
                      ).
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 shrink-0">
                  {al.unexportedEmployees > 0 && (
                    <a
                      href={exportUrlForPeriod(
                        "employee_attendance",
                        "xlsx",
                        al.periodStart,
                        al.periodEnd
                      )}
                      onClick={() => setTimeout(() => void loadMasterData(), 2500)}
                    >
                      <Button size="sm" variant="outline">
                        <Download className="h-3.5 w-3.5" />
                        Export Excel Karyawan
                      </Button>
                    </a>
                  )}
                  {al.unexportedMandors > 0 && (
                    <a
                      href={exportUrlForPeriod(
                        "mandor_attendance",
                        "xlsx",
                        al.periodStart,
                        al.periodEnd
                      )}
                      onClick={() => setTimeout(() => void loadMasterData(), 2500)}
                    >
                      <Button size="sm" variant="outline">
                        <Download className="h-3.5 w-3.5" />
                        Export Excel Mandor
                      </Button>
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {notice && (
          <div
            role="alert"
            className={`flex items-start gap-2 rounded-xl border p-3.5 text-sm ${
              notice.type === "ok"
                ? "border-success-border bg-success-bg text-success"
                : "border-danger-border bg-danger-bg text-danger"
            }`}
          >
            {notice.type === "ok" ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {(tab === "absensi" || tab === "laporan" || tab === "payroll") && (
          <Card>
            <CardContent
              className={`grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 ${
                tab === "absensi"
                  ? "lg:grid-cols-5"
                  : tab === "laporan"
                  ? "sm:grid-cols-3"
                  : ""
              }`}
            >
              <div className="space-y-1">
                <Label htmlFor="startDate">Dari Tanggal</Label>
                <Input
                  id="startDate"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="endDate">Sampai Tanggal</Label>
                <Input
                  id="endDate"
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </div>
              {tab !== "payroll" && (
                <div className="space-y-1">
                  <Label htmlFor="branchFilter">Cabang</Label>
                  <Select
                    id="branchFilter"
                    value={branchFilter}
                    onChange={(e) => setBranchFilter(e.target.value)}
                  >
                    <option value="ALL">Semua Cabang</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
              {tab === "absensi" && (
                <>
                  <div className="space-y-1">
                    <Label htmlFor="subjectFilter">Kategori</Label>
                    <Select
                      id="subjectFilter"
                      value={subjectFilter}
                      onChange={(e) => setSubjectFilter(e.target.value)}
                    >
                      <option value="ALL">Karyawan & Mandor</option>
                      <option value="EMPLOYEE">Karyawan Biasa</option>
                      <option value="MANDOR">Mandor</option>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="searchQuery">Cari Nama</Label>
                    <div className="flex gap-1.5">
                      <Input
                        id="searchQuery"
                        placeholder="Nama karyawan..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={loadOperationalData}
                        aria-label="Muat ulang data"
                      >
                        <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        )}

        {tab === "absensi" && (
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Daftar Kehadiran & Lembur</CardTitle>
                <CardDescription className="tabular-nums">
                  {attendances.length} catatan ditemukan pada rentang {formatWibDateShort(startDate)} –{" "}
                  {formatWibDateShort(endDate)}
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <a href={exportUrl("employee_attendance", "xlsx")}>
                  <Button variant="outline" size="sm">
                    <Download className="h-3.5 w-3.5" />
                    Excel Karyawan
                  </Button>
                </a>
                <a href={exportUrl("mandor_attendance", "xlsx")}>
                  <Button variant="outline" size="sm">
                    <Download className="h-3.5 w-3.5" />
                    Excel Mandor
                  </Button>
                </a>
                <a href={exportUrl("employee_attendance", "csv")}>
                  <Button variant="secondary" size="sm">
                    CSV
                  </Button>
                </a>
              </div>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              {attendances.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Belum ada data absensi pada filter ini.
                </p>
              ) : (
                <table className="w-full min-w-[700px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs font-semibold text-muted-foreground">
                      <th className="py-2.5 pr-3">Tanggal</th>
                      <th className="py-2.5 pr-3">Nama & Role</th>
                      <th className="py-2.5 pr-3">Cabang (Snapshot)</th>
                      <th className="py-2.5 pr-3">Masuk / Lembur</th>
                      <th className="py-2.5 pr-3">Lembur</th>
                      <th className="py-2.5 pr-3">Foto</th>
                      <th className="py-2.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {attendances.map((a) => (
                      <tr key={a.id} className="align-middle">
                        <td className="py-3 pr-3 tabular-nums whitespace-nowrap">
                          {formatWibDateShort(a.date)}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="font-semibold text-foreground">
                            {a.subjectType === "EMPLOYEE" ? a.employeeName : a.mandorName}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {a.subjectType === "EMPLOYEE"
                              ? `${a.employeePosition || "Karyawan"} • Dicatat ${a.mandorName}`
                              : "Mandor (Absen Sendiri)"}
                          </div>
                        </td>
                        <td className="py-3 pr-3">{a.branchName}</td>
                        <td className="py-3 pr-3 tabular-nums whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span>Masuk: {formatWibTime(a.checkInAt)}</span>
                            {a.isHalfDay && <Badge variant="warning">1/2 Hari</Badge>}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            Lembur: {formatWibTime(a.checkOutAt)}
                          </div>
                        </td>
                        <td className="py-3 pr-3 tabular-nums">
                          {a.overtimeHours > 0 ? (
                            <Badge variant="warning">{a.overtimeHours} jam</Badge>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </td>
                        <td className="py-3 pr-3">
                          {!a.photoUrl && !a.checkOutPhotoUrl ? (
                            <span className="text-xs text-muted-foreground">
                              Foto sudah dihapus
                            </span>
                          ) : (
                            <div className="space-y-1">
                              <div className="flex gap-1.5">
                                {a.photoUrl && (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setLightboxUrl(a.photoUrl)}
                                  >
                                    <ImageIcon className="h-3.5 w-3.5" />
                                    Masuk
                                  </Button>
                                )}
                                {a.checkOutPhotoUrl && (
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => setLightboxUrl(a.checkOutPhotoUrl)}
                                  >
                                    <ImageIcon className="h-3.5 w-3.5" />
                                    Lembur
                                  </Button>
                                )}
                              </div>
                              {a.photoPurgeAt && (
                                <p className="text-[11px] text-warning tabular-nums">
                                  Hapus otomatis: {formatWibDateShort(a.photoPurgeAt.slice(0, 10))}
                                </p>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-3 text-right">
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            disabled={deletingAttendanceId === a.id}
                            onClick={() => handleDeleteAttendance(a)}
                          >
                            {deletingAttendanceId === a.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
                            Hapus
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        )}

        {tab === "laporan" && (
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Laporan Harian Cabang</CardTitle>
                <CardDescription>{reports.length} laporan pada rentang ini.</CardDescription>
              </div>
              <div className="flex gap-2">
                <a href={exportUrl("daily_reports", "xlsx")}>
                  <Button variant="outline" size="sm">
                    <Download className="h-3.5 w-3.5" />
                    Export Excel
                  </Button>
                </a>
                <a href={exportUrl("daily_reports", "csv")}>
                  <Button variant="secondary" size="sm">
                    CSV
                  </Button>
                </a>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {reports.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Belum ada laporan harian pada filter ini.
                </p>
              ) : (
                reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="rounded-xl border border-border bg-background/60 p-4 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <Badge>{rep.branchName}</Badge>
                        <span className="font-semibold text-foreground">{rep.mandorName}</span>
                      </div>
                      <span className="tabular-nums text-muted-foreground">
                        {formatWibDateShort(rep.reportDate)}
                      </span>
                    </div>
                    {rep.summary ? (
                      <p className="text-sm text-foreground leading-relaxed">{rep.summary}</p>
                    ) : (
                      <p className="text-xs italic text-muted-foreground">
                        Laporan foto tanpa ringkasan teks
                      </p>
                    )}
                    {rep.issues && (
                      <p className="text-xs font-medium text-warning">
                        Kendala: {rep.issues}
                      </p>
                    )}
                    {rep.photoUrl ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setLightboxUrl(rep.photoUrl)}
                        >
                          <ImageIcon className="h-3.5 w-3.5" />
                          Lihat Foto Progres
                        </Button>
                        {rep.photoPurgeAt && (
                          <span className="text-xs text-warning tabular-nums">
                            Hapus otomatis: {formatWibDateShort(rep.photoPurgeAt.slice(0, 10))}
                          </span>
                        )}
                      </div>
                    ) : null}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        )}

        {tab === "payroll" && (
          <div className="space-y-5">
            <Card>
              <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="paydayWeekday">Jadwal Hari Gajian Mingguan</Label>
                    <Select
                      id="paydayWeekday"
                      value={String(paydayWeekday)}
                      onChange={(e) => handleChangePaydayWeekday(Number(e.target.value))}
                      disabled={savingPayday}
                      className="w-full sm:w-48"
                    >
                      {WEEKDAY_LABELS_ID.map((label, idx) => (
                        <option key={label} value={idx}>
                          Setiap {label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => applyWeeklyPeriod(paydayWeekday, weekOffset - 1)}
                    >
                      Minggu Sebelumnya
                    </Button>
                    <Button
                      type="button"
                      variant={weekOffset === 0 ? "default" : "outline"}
                      size="sm"
                      onClick={() => applyWeeklyPeriod(paydayWeekday, 0)}
                    >
                      Minggu Ini ({WEEKDAY_LABELS_ID[paydayWeekday]})
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => applyWeeklyPeriod(paydayWeekday, weekOffset + 1)}
                    >
                      Minggu Berikutnya
                    </Button>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground tabular-nums">
                  Periode 7 hari berakhir hari{" "}
                  <strong className="text-foreground">{WEEKDAY_LABELS_ID[paydayWeekday]}</strong>
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle>Hitung Gaji Harian, Lembur & Potongan Bon</CardTitle>
                    <Badge variant={payrollLocked ? "default" : "warning"}>
                      {payrollLocked ? "Terkunci (Arsip)" : "Draft Perhitungan"}
                    </Badge>
                  </div>
                  <CardDescription className="tabular-nums">
                    Periode {formatWibDateShort(startDate)} – {formatWibDateShort(endDate)} • Total
                    estimasi dibayarkan:{" "}
                    <strong className="text-foreground">{formatRupiah(totalPayrollAmount)}</strong>
                  </CardDescription>
                </div>
                <Badge variant="secondary">
                  Kunci otomatis setelah hari {WEEKDAY_LABELS_ID[paydayWeekday]} berakhir
                </Badge>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                {payrollItems.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    Belum ada data karyawan atau mandor untuk dihitung.
                  </p>
                ) : (
                  <table className="w-full min-w-[920px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-border text-xs font-semibold text-muted-foreground">
                        <th className="py-2.5 pr-3">Nama</th>
                        <th className="py-2.5 pr-3">Hadir</th>
                        <th className="py-2.5 pr-3">Tarif Harian</th>
                        <th className="py-2.5 pr-3">Lembur</th>
                        <th className="py-2.5 pr-3">Tunjangan</th>
                        <th className="py-2.5 pr-3">Potongan Bon</th>
                        <th className="py-2.5 pr-3">Potongan Lain</th>
                        <th className="py-2.5 text-right">Total Gaji</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70 tabular-nums">
                      {payrollItems.map((item) => {
                        const key = `${item.subjectType}:${item.subjectId}`;
                        const adj = adjustments[key] || {
                          allowance: item.allowance,
                          deduction: item.deduction,
                        };
                        const grossWithAllowance = Math.round(
                          item.totalDays * item.baseRate +
                            item.totalOvertimeHours * item.overtimeRate +
                            adj.allowance
                        );
                        const availableForDebt = Math.max(0, grossWithAllowance - adj.deduction);
                        const autoDebtCut = Math.min(availableForDebt, item.debtInstallment);
                        const remainingAfterPay = Math.max(0, item.debtBalance - autoDebtCut);
                        const netSalary = payrollLocked
                          ? item.totalSalary
                          : Math.max(0, grossWithAllowance - adj.deduction - autoDebtCut);

                        return (
                          <tr key={key}>
                            <td className="py-3 pr-3">
                              <div className="font-semibold text-foreground">{item.subjectName}</div>
                              <div className="text-xs text-muted-foreground">
                                {item.positionOrRole}
                              </div>
                            </td>
                            <td className="py-3 pr-3">{item.totalDays} hari</td>
                            <td className="py-3 pr-3">{formatRupiah(item.baseRate)}</td>
                            <td className="py-3 pr-3">
                              {item.totalOvertimeHours} jam × {formatRupiah(item.overtimeRate)}
                            </td>
                            <td className="py-3 pr-3">
                              {payrollLocked ? (
                                formatRupiah(item.allowance)
                              ) : (
                                <Input
                                  type="number"
                                  min="0"
                                  step="5000"
                                  className="h-9 w-28"
                                  value={adj.allowance}
                                  onChange={(e) =>
                                    setAdjustments((prev) => ({
                                      ...prev,
                                      [key]: {
                                        allowance: Math.max(0, Number(e.target.value) || 0),
                                        deduction: adj.deduction,
                                      },
                                    }))
                                  }
                                />
                              )}
                            </td>
                            <td className="py-3 pr-3">
                              {payrollLocked ? (
                                <span className="text-xs text-muted-foreground">
                                  Termasuk di potongan
                                </span>
                              ) : item.debtBalance > 0 ? (
                                <div>
                                  <div className="font-semibold text-destructive">
                                    -{formatRupiah(autoDebtCut)}
                                  </div>
                                  {remainingAfterPay > 0 && (
                                    <div className="text-xs text-muted-foreground">
                                      Sisa bon: {formatRupiah(remainingAfterPay)}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-muted-foreground">-</span>
                              )}
                            </td>
                            <td className="py-3 pr-3">
                              {payrollLocked ? (
                                formatRupiah(item.deduction)
                              ) : (
                                <Input
                                  type="number"
                                  min="0"
                                  step="5000"
                                  className="h-9 w-28"
                                  value={adj.deduction}
                                  onChange={(e) =>
                                    setAdjustments((prev) => ({
                                      ...prev,
                                      [key]: {
                                        allowance: adj.allowance,
                                        deduction: Math.max(0, Number(e.target.value) || 0),
                                      },
                                    }))
                                  }
                                />
                              )}
                            </td>
                            <td className="py-3 text-right font-bold text-foreground">
                              {formatRupiah(netSalary)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </CardContent>
            </Card>

            <div className="grid gap-5 lg:grid-cols-3">
              <Card>
                <CardHeader>
                  <CardTitle>Tambah Bon / Hutang</CardTitle>
                  <CardDescription>
                    Hanya Admin yang dapat mencatat bon. Nominal bon otomatis memotong gaji periode
                    gajian berjalan.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleAddDebt} className="space-y-3">
                    <div className="space-y-1">
                      <Label htmlFor="debtTarget">Karyawan / Mandor</Label>
                      <Select
                        id="debtTarget"
                        value={debtTarget}
                        onChange={(e) => setDebtTarget(e.target.value)}
                        required
                      >
                        <option value="">Pilih nama</option>
                        <optgroup label="Karyawan">
                          {employees
                            .filter((e) => e.isActive)
                            .map((e) => (
                              <option key={`EMPLOYEE:${e.id}`} value={`EMPLOYEE:${e.id}`}>
                                {e.fullName} ({e.position})
                              </option>
                            ))}
                        </optgroup>
                        <optgroup label="Mandor">
                          {mandors
                            .filter((m) => m.isActive)
                            .map((m) => (
                              <option key={`MANDOR:${m.id}`} value={`MANDOR:${m.id}`}>
                                {m.fullName} (Mandor)
                              </option>
                            ))}
                        </optgroup>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="debtAmount">Jumlah Bon / Hutang (Rp)</Label>
                      <Input
                        id="debtAmount"
                        type="number"
                        min="1"
                        step="1"
                        placeholder="Contoh: 500000"
                        value={debtAmount}
                        onChange={(e) => setDebtAmount(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="debtTenor">Panjang Tenor (kali gajian)</Label>
                      <Input
                        id="debtTenor"
                        type="number"
                        min="1"
                        max="52"
                        step="1"
                        placeholder="1"
                        value={debtTenor}
                        onChange={(e) => setDebtTenor(e.target.value)}
                        required
                      />
                      {Number(debtAmount) > 0 && Math.floor(Number(debtTenor)) > 1 && (
                        <p className="text-xs text-muted-foreground tabular-nums">
                          Estimasi cicilan:{" "}
                          <strong className="text-foreground">
                            {formatRupiah(
                              Math.ceil(
                                Number(debtAmount) / Math.max(1, Math.floor(Number(debtTenor)))
                              )
                            )}
                          </strong>{" "}
                          / gajian ({Math.floor(Number(debtTenor))}x gajian)
                        </p>
                      )}
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="debtNotes">Catatan (opsional)</Label>
                      <Input
                        id="debtNotes"
                        placeholder="Contoh: Kasbon kebutuhan keluarga"
                        value={debtNotes}
                        onChange={(e) => setDebtNotes(e.target.value)}
                      />
                    </div>
                    <Button type="submit" className="w-full" disabled={savingDebt}>
                      {savingDebt ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Menyimpan...
                        </>
                      ) : (
                        <>
                          <Plus className="h-4 w-4" />
                          Tambah Bon / Hutang
                        </>
                      )}
                    </Button>
                  </form>
                </CardContent>
              </Card>

              <Card className="lg:col-span-2">
                <CardHeader>
                  <CardTitle>Daftar Bon / Hutang ({debts.length})</CardTitle>
                  <CardDescription>
                    Bon berstatus Belum Lunas otomatis dipotong sesuai cicilan tenor setiap periode
                    gajian, atau dapat dilunasi langsung oleh Admin.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {debts.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">
                      Belum ada catatan bon atau hutang.
                    </p>
                  ) : (
                    debts.map((debt) => {
                      const nextInstallment =
                        debt.status === "OPEN" && debt.remainingAmount > 0
                          ? Math.ceil(debt.remainingAmount / Math.max(1, debt.remainingTenor))
                          : 0;
                      return (
                        <div
                          key={debt.id}
                          className="flex flex-col gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-foreground">
                                {debt.subjectName}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                ({debt.subjectRole})
                              </span>
                              <Badge variant={debt.status === "OPEN" ? "warning" : "default"}>
                                {debt.status === "OPEN" ? "Belum Lunas" : "Lunas"}
                              </Badge>
                              <Badge variant="secondary">
                                Tenor {debt.tenor}x
                                {debt.status === "OPEN" ? ` (sisa ${debt.remainingTenor}x)` : ""}
                              </Badge>
                            </div>
                            <p className="text-xs text-muted-foreground tabular-nums">
                              Nominal:{" "}
                              <strong className="text-foreground">
                                {formatRupiah(debt.amount)}
                              </strong>{" "}
                              • Sisa:{" "}
                              <strong
                                className={
                                  debt.remainingAmount > 0
                                    ? "text-destructive"
                                    : "text-foreground"
                                }
                              >
                                {formatRupiah(debt.remainingAmount)}
                              </strong>
                              {nextInstallment > 0 && (
                                <>
                                  {" "}
                                  • Cicilan:{" "}
                                  <strong className="text-foreground">
                                    {formatRupiah(nextInstallment)}/gajian
                                  </strong>
                                </>
                              )}{" "}
                              • {formatWibDateShort(debt.createdAt.slice(0, 10))}
                            </p>
                            {debt.notes && (
                              <p className="text-xs text-muted-foreground">
                                Catatan: {debt.notes}
                              </p>
                            )}
                          </div>
                          {debt.status === "OPEN" && (
                            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setSettlingDebt(debt)}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Lunaskan
                              </Button>
                              {debt.remainingAmount === debt.amount && (
                                <Button
                                  type="button"
                                  variant="destructive"
                                  size="sm"
                                  disabled={deletingDebtId === debt.id}
                                  onClick={() => handleDeleteDebt(debt)}
                                >
                                  {deletingDebtId === debt.id ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Trash2 className="h-3.5 w-3.5" />
                                  )}
                                  Hapus
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {tab === "cabang" && (
          <AdminBranchesTab
            branches={branches}
            onNotice={setNotice}
            onConfirm={setConfirmState}
            onReload={loadMasterData}
          />
        )}

        {tab === "tim" && (
          <div className="grid gap-5 lg:grid-cols-3">
            <div ref={memberFormRef} className="scroll-mt-28">
              <Card className={editingMember ? "ring-2 ring-primary" : undefined}>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle>
                      {editingMember
                        ? editingMember.role === "MANDOR"
                          ? "Edit Akun Mandor"
                          : "Edit Karyawan"
                        : "Tambah Anggota Tim"}
                    </CardTitle>
                    {editingMember && <Badge>Mode Edit</Badge>}
                  </div>
                  <CardDescription>
                    {memberRole === "MANDOR"
                      ? "Mandor mendapat akun login (username & password) dan cabang tugas."
                      : "Pekerja, Kepala Tukang, dan Tukang tidak perlu login; absensi dicatat oleh Mandor."}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleSaveMember} className="space-y-3">
                    <div className="space-y-1">
                      <Label htmlFor="memberRole">Role</Label>
                      <Select
                        id="memberRole"
                        value={memberRole}
                        onChange={(e) => handleRoleChange(e.target.value as MemberRole)}
                        disabled={editingMember?.role === "MANDOR"}
                      >
                        <option value="Pekerja">Pekerja</option>
                        <option value="Kepala Tukang">Kepala Tukang</option>
                        <option value="Tukang">Tukang</option>
                        <option value="MANDOR" disabled={editingMember?.role === "EMPLOYEE"}>
                          Mandor
                        </option>
                      </Select>
                    </div>

                    <div className="space-y-1">
                      <Label htmlFor="memberName">Nama Lengkap</Label>
                      <Input
                        ref={memberNameInputRef}
                        id="memberName"
                        value={memberName}
                        onChange={(e) => setMemberName(e.target.value)}
                        required
                      />
                    </div>

                    {memberRole === "MANDOR" && (
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <Label htmlFor="memberUser">Username</Label>
                          <Input
                            id="memberUser"
                            autoComplete="off"
                            autoCapitalize="none"
                            autoCorrect="off"
                            spellCheck={false}
                            value={memberUsername}
                            onChange={(e) => setMemberUsername(e.target.value)}
                            required
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="memberPass">
                            {editingMember ? "Password Baru" : "Password"}
                          </Label>
                          <Input
                            id="memberPass"
                            type="password"
                            autoComplete="new-password"
                            placeholder={
                              editingMember ? "Kosongkan jika tetap" : "Min. 1 karakter"
                            }
                            value={memberPassword}
                            onChange={(e) => setMemberPassword(e.target.value)}
                            required={!editingMember}
                          />
                        </div>
                      </div>
                    )}

                    <div className="space-y-1">
                      <Label htmlFor="memberBranch">Cabang Tugas</Label>
                      <Select
                        id="memberBranch"
                        value={memberBranchId}
                        onChange={(e) => setMemberBranchId(e.target.value)}
                        required
                      >
                        <option value="">Pilih cabang</option>
                        {branches
                          .filter((b) => b.isActive || String(b.id) === memberBranchId)
                          .map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                      </Select>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label htmlFor="memberSal">Gaji Harian (Rp)</Label>
                        <Input
                          id="memberSal"
                          type="number"
                          min="0"
                          value={memberSalary}
                          onChange={(e) => setMemberSalary(e.target.value)}
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="memberOt">Lembur / Jam (Rp)</Label>
                        <Input
                          id="memberOt"
                          type="number"
                          min="0"
                          value={memberOvertime}
                          onChange={(e) => setMemberOvertime(e.target.value)}
                          required
                        />
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <Button type="submit" className="flex-1" disabled={savingMember}>
                        {savingMember ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            {editingMember ? "Memperbarui..." : "Menyimpan..."}
                          </>
                        ) : editingMember ? (
                          <>
                            <CheckCircle2 className="h-4 w-4" />
                            Simpan Perubahan
                          </>
                        ) : (
                          <>
                            <Plus className="h-4 w-4" />
                            {memberRole === "MANDOR" ? "Buat Akun Mandor" : "Tambah Karyawan"}
                          </>
                        )}
                      </Button>
                      {editingMember && (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => resetMemberForm(memberRole)}
                          disabled={savingMember}
                        >
                          <X className="h-4 w-4" />
                          Batal
                        </Button>
                      )}
                    </div>
                  </form>
                </CardContent>
              </Card>
            </div>

            <div className="space-y-5 lg:col-span-2">
              <Card>
                <CardHeader>
                  <CardTitle>Daftar Karyawan ({employees.length})</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {employees.map((emp) => {
                    const isEditingThis =
                      editingMember?.role === "EMPLOYEE" && editingMember.id === emp.id;
                    return (
                      <div
                        key={emp.id}
                        className={`flex flex-col gap-3 rounded-lg border p-3 transition-colors sm:flex-row sm:items-center sm:justify-between ${
                          isEditingThis ? "border-primary bg-accent/40" : "border-border"
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-foreground">{emp.fullName}</span>
                            <Badge variant={emp.isActive ? "default" : "secondary"}>
                              {emp.isActive ? "Aktif" : "Arsip"}
                            </Badge>
                            {isEditingThis && <Badge variant="warning">Sedang Diedit</Badge>}
                          </div>
                          <p className="text-xs text-muted-foreground tabular-nums leading-relaxed">
                            {emp.position} • {emp.branchName || "Belum ada cabang"} • Harian{" "}
                            {formatRupiah(emp.baseSalary)} • Lembur{" "}
                            {formatRupiah(emp.overtimeRate)}/jam
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => handleStartEditEmployee(emp)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => handleToggleEmployee(emp)}
                          >
                            {emp.isActive ? "Arsipkan" : "Aktifkan"}
                          </Button>
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            disabled={deletingEmployeeId === emp.id}
                            onClick={() => handleDeleteEmployee(emp)}
                          >
                            {deletingEmployeeId === emp.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
                            Hapus
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Daftar Akun Mandor ({mandors.length})</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {mandors.map((m) => {
                    const isEditingThis =
                      editingMember?.role === "MANDOR" && editingMember.id === m.id;
                    return (
                      <div
                        key={m.id}
                        className={`flex flex-col gap-3 rounded-lg border p-3 transition-colors sm:flex-row sm:items-center sm:justify-between ${
                          isEditingThis ? "border-primary bg-accent/40" : "border-border"
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-foreground">{m.fullName}</span>
                            <span className="text-xs text-muted-foreground">@{m.username}</span>
                            <Badge variant={m.isActive ? "default" : "secondary"}>
                              {m.isActive ? "Aktif" : "Nonaktif"}
                            </Badge>
                            {isEditingThis && <Badge variant="warning">Sedang Diedit</Badge>}
                          </div>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            Harian {formatRupiah(m.baseSalary)} • Lembur {formatRupiah(m.overtimeRate)}
                            /jam
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <Select
                            className="h-9 w-full text-xs sm:w-40"
                            value={m.branchId || ""}
                            onChange={(e) =>
                              handleChangeMandorBranch(m, Number(e.target.value))
                            }
                            aria-label={`Cabang tugas ${m.fullName}`}
                          >
                            {branches.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.name}
                              </option>
                            ))}
                          </Select>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => handleStartEditMandor(m)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => handleToggleMandor(m)}
                          >
                            {m.isActive ? "Nonaktifkan" : "Aktifkan"}
                          </Button>
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            disabled={deletingMandorId === m.id}
                            onClick={() => handleDeleteMandor(m)}
                          >
                            {deletingMandorId === m.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
                            Hapus
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            </div>
          </div>
        )}
      </main>

      <PhotoLightbox
        src={lightboxUrl}
        alt="Foto absensi atau laporan"
        maxWidthClass="max-w-2xl"
        onClose={() => setLightboxUrl(null)}
      />

      <ConfirmDialog
        state={confirmState}
        onClose={() => setConfirmState(null)}
      />

      {settlingDebt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => settlingMode === null && setSettlingDebt(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-foreground">
                  Lunaskan Bon: {settlingDebt.subjectName}
                </h3>
                <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                  Sisa hutang:{" "}
                  <strong className="text-destructive">
                    {formatRupiah(settlingDebt.remainingAmount)}
                  </strong>{" "}
                  • Sisa tenor: {settlingDebt.remainingTenor}x gajian
                </p>
              </div>
              <button
                type="button"
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                disabled={settlingMode !== null}
                onClick={() => setSettlingDebt(null)}
                aria-label="Tutup dialog pelunasan"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5">
              <Button
                type="button"
                className="h-auto w-full flex-col items-start gap-0.5 py-3 text-left whitespace-normal"
                disabled={settlingMode !== null}
                onClick={() => handleSettleDebt(settlingDebt, "OUTSIDE_PAYROLL")}
              >
                <span className="flex items-center gap-1.5 font-semibold">
                  {settlingMode === "OUTSIDE_PAYROLL" ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  )}
                  Bayar di Luar Gaji (Lunas Sekarang)
                </span>
                <span className="text-xs font-normal leading-relaxed opacity-90">
                  Sisa hutang langsung menjadi Rp 0 (bayar tunai/transfer) dan tidak memotong gaji
                  minggu ini.
                </span>
              </Button>

              <Button
                type="button"
                variant="outline"
                className="h-auto w-full flex-col items-start gap-0.5 py-3 text-left whitespace-normal"
                disabled={settlingMode !== null || settlingDebt.remainingTenor <= 1}
                onClick={() => handleSettleDebt(settlingDebt, "PAYROLL")}
              >
                <span className="flex items-center gap-1.5 font-semibold">
                  {settlingMode === "PAYROLL" ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                  ) : (
                    <Wallet className="h-4 w-4 shrink-0" />
                  )}
                  Potong dari Gaji Periode Ini
                </span>
                <span className="text-xs font-normal leading-relaxed text-muted-foreground">
                  {settlingDebt.remainingTenor <= 1
                    ? "Hutang ini sudah dijadwalkan dipotong penuh pada gajian periode ini."
                    : "Sisa tenor diubah ke 1x agar seluruh sisa hutang langsung dipotong dari gaji minggu ini."}
                </span>
              </Button>
            </div>

            <div className="mt-4 flex justify-end">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={settlingMode !== null}
                onClick={() => setSettlingDebt(null)}
              >
                Batal
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
