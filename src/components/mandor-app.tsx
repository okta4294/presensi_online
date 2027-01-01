"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Camera,
  CheckCircle2,
  ClipboardList,
  Clock,
  History,
  Loader2,
  LogOut,
  MapPin,
  RefreshCw,
  Trash2,
  UserCheck,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { PhotoLightbox } from "@/components/ui/photo-lightbox";
import { ConfirmDialog, type ConfirmState } from "@/components/ui/confirm-dialog";
import { LiveCameraCapture } from "@/components/live-camera-capture";
import type { CompressedPhotoResult } from "@/lib/image-compress";
import { formatWibDateShort, formatWibTime, getTodayWibDate } from "@/lib/utils";

interface MandorUser {
  id: number;
  fullName: string;
  username: string;
  branchId: number | null;
  branchName: string;
}

interface EmployeeOption {
  id: number;
  fullName: string;
  position: string;
}

interface AttendanceItem {
  id: number;
  subjectType: "EMPLOYEE" | "MANDOR";
  employeeId: number | null;
  employeeName: string | null;
  mandorName: string;
  branchName: string;
  date: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  overtimeHours: number;
  isHalfDay?: boolean;
  photoUrl: string;
  checkOutPhotoUrl: string | null;
  notes: string;
}

interface ReportItem {
  id: number;
  reportDate: string;
  branchName: string;
  summary: string;
  issues: string;
  photoUrl: string | null;
}

type ActionType = "CHECK_IN" | "HALF_DAY" | "OVERTIME";

const ACTION_LABELS: Record<ActionType, string> = {
  CHECK_IN: "Absen Masuk",
  HALF_DAY: "Absen 1/2 Hari",
  OVERTIME: "Absen Lembur",
};

export function MandorApp({ user }: { user: MandorUser }) {
  const router = useRouter();
  const [tab, setTab] = useState<"absen" | "laporan" | "riwayat">("absen");

  // Shared data
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [attendances, setAttendances] = useState<AttendanceItem[]>([]);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  // Attendance form state
  const [subjectType, setSubjectType] = useState<"EMPLOYEE" | "MANDOR">("EMPLOYEE");
  const [employeeId, setEmployeeId] = useState("");
  const [actionType, setActionType] = useState<ActionType>("CHECK_IN");
  const [notes, setNotes] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string>("");
  const [photoSizeKb, setPhotoSizeKb] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Daily report form state
  const [summary, setSummary] = useState("");
  const [issues, setIssues] = useState("");
  const [reportPhotoFile, setReportPhotoFile] = useState<File | null>(null);
  const [reportPhotoPreview, setReportPhotoPreview] = useState("");
  const [reportPhotoKb, setReportPhotoKb] = useState(0);
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [reportFeedback, setReportFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [attendanceMediaBusy, setAttendanceMediaBusy] = useState(false);
  const [reportMediaBusy, setReportMediaBusy] = useState(false);

  // Lightbox & delete states
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [deletingAttId, setDeletingAttId] = useState<number | null>(null);
  const [deletingRepId, setDeletingRepId] = useState<number | null>(null);

  async function loadAll() {
    setLoadingData(true);
    try {
      const [empRes, attRes, repRes] = await Promise.all([
        fetch("/api/employees?activeOnly=true"),
        fetch("/api/attendances"),
        fetch("/api/reports"),
      ]);
      if (empRes.ok) {
        const d = await empRes.json();
        setEmployees(d.employees || []);
      }
      if (attRes.ok) {
        const d = await attRes.json();
        setAttendances(d.attendances || []);
      }
      if (repRes.ok) {
        const d = await repRes.json();
        setReports(d.reports || []);
      }
    } finally {
      setLoadingData(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  function handleAttendanceCapture(result: CompressedPhotoResult) {
    setFeedback(null);
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoFile(result.file);
    setPhotoPreview(result.previewUrl);
    setPhotoSizeKb(result.sizeKb);
  }

  async function handleSubmitAttendance(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (subjectType === "EMPLOYEE" && !employeeId) {
      setFeedback({ type: "err", text: "Pilih nama karyawan terlebih dahulu." });
      return;
    }
    if (!photoFile) {
      setFeedback({ type: "err", text: "Ambil foto kamera terlebih dahulu." });
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("subjectType", subjectType);
      fd.append("actionType", actionType);
      if (subjectType === "EMPLOYEE") fd.append("employeeId", employeeId);
      if (notes) fd.append("notes", notes);
      fd.append("photo", photoFile);

      const res = await fetch("/api/attendances", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "err", text: data.error || "Gagal menyimpan absensi." });
        return;
      }

      setFeedback({
        type: "ok",
        text: `${ACTION_LABELS[actionType]} tersimpan dengan waktu server WIB.`,
      });
      setPhotoFile(null);
      if (photoPreview) URL.revokeObjectURL(photoPreview);
      setPhotoPreview("");
      setPhotoSizeKb(0);
      setNotes("");
      await loadAll();
    } catch {
      setFeedback({ type: "err", text: "Gagal mengirim data. Periksa sinyal seluler." });
    } finally {
      setSubmitting(false);
    }
  }

  function handleReportCapture(result: CompressedPhotoResult) {
    setReportFeedback(null);
    if (reportPhotoPreview) URL.revokeObjectURL(reportPhotoPreview);
    setReportPhotoFile(result.file);
    setReportPhotoPreview(result.previewUrl);
    setReportPhotoKb(result.sizeKb);
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    setReportFeedback(null);
    if (!summary.trim() && !reportPhotoFile) {
      setReportFeedback({
        type: "err",
        text: "Isi ringkasan pekerjaan atau ambil foto progres terlebih dahulu.",
      });
      return;
    }

    setReportSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("summary", summary.trim());
      fd.append("issues", issues.trim());
      if (reportPhotoFile) fd.append("photo", reportPhotoFile);

      const res = await fetch("/api/reports", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        setReportFeedback({ type: "err", text: data.error || "Gagal menyimpan laporan." });
        return;
      }

      setReportFeedback({ type: "ok", text: "Laporan harian berhasil dikirim." });
      setSummary("");
      setIssues("");
      setReportPhotoFile(null);
      if (reportPhotoPreview) URL.revokeObjectURL(reportPhotoPreview);
      setReportPhotoPreview("");
      setReportPhotoKb(0);
      await loadAll();
    } catch {
      setReportFeedback({ type: "err", text: "Gagal mengirim laporan. Periksa sinyal." });
    } finally {
      setReportSubmitting(false);
    }
  }

  function handleDeleteAttendance(att: AttendanceItem) {
    if (deletingAttId !== null) return;
    const label =
      att.subjectType === "EMPLOYEE"
        ? att.employeeName || "karyawan"
        : `${att.mandorName} (Mandor)`;
    setConfirmState({
      title: "Hapus Data Absensi?",
      message: `Hapus data absensi "${label}" tanggal ${formatWibDateShort(att.date)}? Setelah dihapus, Anda bisa input absensi ulang.`,
      confirmLabel: "Hapus",
      destructive: true,
      onConfirm: async () => {
        setDeletingAttId(att.id);
        setFeedback(null);
        try {
          const res = await fetch(`/api/attendances?id=${att.id}`, { method: "DELETE" });
          const data = await res.json();
          if (!res.ok) {
            setFeedback({ type: "err", text: data.error || "Gagal menghapus absensi." });
            return;
          }
          setFeedback({ type: "ok", text: "Data absensi dihapus. Silakan input ulang jika diperlukan." });
          await loadAll();
        } catch {
          setFeedback({ type: "err", text: "Koneksi gagal saat menghapus absensi." });
        } finally {
          setDeletingAttId(null);
        }
      },
    });
  }

  function handleDeleteReport(rep: ReportItem) {
    if (deletingRepId !== null) return;
    setConfirmState({
      title: "Hapus Laporan Harian?",
      message: `Hapus laporan harian tanggal ${formatWibDateShort(rep.reportDate)}? Setelah dihapus, Anda bisa mengirim laporan baru.`,
      confirmLabel: "Hapus",
      destructive: true,
      onConfirm: async () => {
        setDeletingRepId(rep.id);
        setReportFeedback(null);
        try {
          const res = await fetch(`/api/reports?id=${rep.id}`, { method: "DELETE" });
          const data = await res.json();
          if (!res.ok) {
            setReportFeedback({ type: "err", text: data.error || "Gagal menghapus laporan." });
            return;
          }
          setReportFeedback({ type: "ok", text: "Laporan harian dihapus. Silakan kirim laporan baru." });
          await loadAll();
        } catch {
          setReportFeedback({ type: "err", text: "Koneksi gagal saat menghapus laporan." });
        } finally {
          setDeletingRepId(null);
        }
      },
    });
  }

  const today = getTodayWibDate();
  const todayAttendances = attendances.filter((a) => a.date === today);
  const todayCount = todayAttendances.length;
  const activeFormTab = tab === "laporan" ? "laporan" : "absen";

  const checkedInEmpIds = new Set(
    todayAttendances
      .filter((a) => a.subjectType === "EMPLOYEE" && a.employeeId !== null)
      .map((a) => a.employeeId as number)
  );
  const checkedOutEmpIds = new Set(
    todayAttendances
      .filter((a) => a.subjectType === "EMPLOYEE" && a.employeeId !== null && a.checkOutAt)
      .map((a) => a.employeeId as number)
  );
  const mandorTodayAtt = todayAttendances.find((a) => a.subjectType === "MANDOR");
  const mandorAlreadyDone =
    actionType === "OVERTIME" ? Boolean(mandorTodayAtt?.checkOutAt) : Boolean(mandorTodayAtt);

  function isEmployeeBlocked(empId: number): boolean {
    return actionType === "OVERTIME"
      ? checkedOutEmpIds.has(empId)
      : checkedInEmpIds.has(empId);
  }

  const selectedEmpBlocked =
    subjectType === "EMPLOYEE" && employeeId !== "" && isEmployeeBlocked(Number(employeeId));

  return (
    <div className="min-h-dvh bg-background pb-24 lg:pb-10">
      <header className="sticky top-0 z-20 border-b border-border bg-card">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-4 px-4 py-3 lg:max-w-6xl lg:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src="/logo.png"
              alt="Logo Presensi"
              width={36}
              height={36}
              className="h-9 w-9 shrink-0 rounded-lg border border-border bg-white p-0.5 object-contain"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-base font-bold text-foreground lg:text-lg">
                  {user.fullName}
                </h1>
                <Badge variant="secondary" className="hidden sm:inline-flex">
                  Mandor
                </Badge>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
                <span className="truncate font-medium text-foreground/80">
                  {user.branchName}
                </span>
                <span className="hidden sm:inline">•</span>
                <span className="hidden tabular-nums sm:inline">
                  {formatWibDateShort(today)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden items-center gap-1 rounded-lg border border-border bg-background p-1 lg:flex">
              <button
                type="button"
                aria-current={activeFormTab === "absen" ? "page" : undefined}
                onClick={() => setTab("absen")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold transition-colors cursor-pointer ${
                  activeFormTab === "absen"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Camera className="h-4 w-4" />
                Absensi Foto
              </button>
              <button
                type="button"
                aria-current={activeFormTab === "laporan" ? "page" : undefined}
                onClick={() => setTab("laporan")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold transition-colors cursor-pointer ${
                  activeFormTab === "laporan"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <ClipboardList className="h-4 w-4" />
                Laporan Harian
              </button>
            </div>
            <Button variant="outline" size="sm" onClick={handleLogout}>
              <LogOut className="h-4 w-4" />
              Keluar
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-lg px-4 pt-4 space-y-4 lg:max-w-6xl lg:px-6 lg:pt-6">
        {!user.branchId && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-danger-border bg-danger-bg p-3.5 text-sm text-danger"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>Akun Anda belum ditugaskan ke cabang aktif. Hubungi Admin sebelum melakukan absensi.</span>
          </div>
        )}

        <div className="lg:grid lg:grid-cols-12 lg:items-start lg:gap-6">
          <section className={tab === "riwayat" ? "hidden lg:col-span-5 lg:block" : "lg:col-span-5"}>
            {activeFormTab === "absen" && (
              <Card>
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <CardTitle>Catat Absensi Foto</CardTitle>
                    <Badge className="tabular-nums">Hari ini: {todayCount}</Badge>
                  </div>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleSubmitAttendance} className="space-y-4">
                {feedback && (
                  <div
                    role="alert"
                    className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${
                      feedback.type === "ok"
                        ? "border-success-border bg-success-bg text-success"
                        : "border-danger-border bg-danger-bg text-danger"
                    }`}
                  >
                    {feedback.type === "ok" ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    ) : (
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    )}
                    <span>{feedback.text}</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    aria-pressed={subjectType === "EMPLOYEE"}
                    onClick={() => setSubjectType("EMPLOYEE")}
                    className={`h-11 rounded-lg border text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer ${
                      subjectType === "EMPLOYEE"
                        ? "border-primary bg-accent text-accent-foreground"
                        : "border-input bg-card text-muted-foreground hover:bg-secondary/60"
                    }`}
                  >
                    Karyawan
                  </button>
                  <button
                    type="button"
                    aria-pressed={subjectType === "MANDOR"}
                    onClick={() => setSubjectType("MANDOR")}
                    className={`h-11 rounded-lg border text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer ${
                      subjectType === "MANDOR"
                        ? "border-primary bg-accent text-accent-foreground"
                        : "border-input bg-card text-muted-foreground hover:bg-secondary/60"
                    }`}
                  >
                    Diri Sendiri
                  </button>
                </div>

                {subjectType === "EMPLOYEE" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="employeeId">Pilih Karyawan</Label>
                    <Select
                      id="employeeId"
                      value={selectedEmpBlocked ? "" : employeeId}
                      onChange={(e) => setEmployeeId(e.target.value)}
                      required
                    >
                      <option value="">
                        {employees.length === 0
                          ? "Belum ada karyawan di cabang ini"
                          : "Pilih nama karyawan"}
                      </option>
                      {employees.map((emp) => {
                        const blocked = isEmployeeBlocked(emp.id);
                        const blockedSuffix =
                          actionType === "OVERTIME"
                            ? " (Sudah Absen Lembur)"
                            : " (Sudah Absen Masuk)";
                        return (
                          <option key={emp.id} value={emp.id} disabled={blocked}>
                            {emp.fullName} ({emp.position})
                            {blocked ? blockedSuffix : ""}
                          </option>
                        );
                      })}
                    </Select>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    aria-pressed={actionType === "CHECK_IN"}
                    onClick={() => setActionType("CHECK_IN")}
                    className={`h-11 rounded-lg border px-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer sm:text-sm ${
                      actionType === "CHECK_IN"
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-input bg-card text-foreground hover:bg-secondary/60"
                    }`}
                  >
                    Absen Masuk
                  </button>
                  <button
                    type="button"
                    aria-pressed={actionType === "HALF_DAY"}
                    onClick={() => setActionType("HALF_DAY")}
                    className={`h-11 rounded-lg border px-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer sm:text-sm ${
                      actionType === "HALF_DAY"
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-input bg-card text-foreground hover:bg-secondary/60"
                    }`}
                  >
                    Absen 1/2 Hari
                  </button>
                  <button
                    type="button"
                    aria-pressed={actionType === "OVERTIME"}
                    onClick={() => setActionType("OVERTIME")}
                    className={`h-11 rounded-lg border px-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer sm:text-sm ${
                      actionType === "OVERTIME"
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-input bg-card text-foreground hover:bg-secondary/60"
                    }`}
                  >
                    Absen Lembur
                  </button>
                </div>

                <div className="space-y-1.5">
                  <Label>Bukti Foto + GPS Kamera Langsung (Watermark Otomatis)</Label>
                  <LiveCameraCapture
                    branchName={user.branchName}
                    subjectLabel={
                      subjectType === "MANDOR"
                        ? `Mandor: ${user.fullName}`
                        : employees.find((x) => String(x.id) === employeeId)
                        ? `Karyawan: ${employees.find((x) => String(x.id) === employeeId)?.fullName}`
                        : undefined
                    }
                    includeGps
                    defaultFacingMode={subjectType === "MANDOR" ? "user" : "environment"}
                    previewUrl={photoPreview}
                    sizeKb={photoSizeKb}
                    buttonLabel="Buka Kamera Langsung"
                    retakeLabel="Ambil Ulang Foto Kamera"
                    onCapture={handleAttendanceCapture}
                    onError={(msg) => setFeedback({ type: "err", text: msg })}
                    onBusyChange={setAttendanceMediaBusy}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="notes">Catatan (opsional)</Label>
                  <Input
                    id="notes"
                    placeholder="Contoh: Shift pagi / tugas lapangan"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>

                {subjectType === "MANDOR" && mandorAlreadyDone && (
                  <p className="rounded-lg border border-warning-border bg-warning-bg px-3 py-2 text-xs text-warning">
                    Anda sudah tercatat{" "}
                    {actionType === "OVERTIME" ? "absen lembur" : "absen masuk"} hari ini. Hapus
                    data di Riwayat jika ada kesalahan foto.
                  </p>
                )}

                <Button
                  type="submit"
                  size="lg"
                  className="w-full"
                  disabled={
                    submitting ||
                    attendanceMediaBusy ||
                    !photoFile ||
                    !user.branchId ||
                    (subjectType === "MANDOR" && mandorAlreadyDone) ||
                    selectedEmpBlocked
                  }
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Mengirim Absensi...
                    </>
                  ) : attendanceMediaBusy ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Memproses Foto & Lokasi...
                    </>
                  ) : (
                    <>
                      <UserCheck className="h-4 w-4" />
                      Simpan {ACTION_LABELS[actionType]}
                    </>
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        {activeFormTab === "laporan" && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle>Laporan Harian Cabang</CardTitle>
              <p className="text-xs text-muted-foreground">
                Cabang: <strong className="text-foreground">{user.branchName}</strong> •{" "}
                {formatWibDateShort(today)}
              </p>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmitReport} className="space-y-4">
                {reportFeedback && (
                  <div
                    role="alert"
                    className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${
                      reportFeedback.type === "ok"
                        ? "border-success-border bg-success-bg text-success"
                        : "border-danger-border bg-danger-bg text-danger"
                    }`}
                  >
                    {reportFeedback.type === "ok" ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    ) : (
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    )}
                    <span>{reportFeedback.text}</span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="summary">Ringkasan Pekerjaan Hari Ini (opsional)</Label>
                  <Textarea
                    id="summary"
                    placeholder="Tulis progres pekerjaan utama (opsional jika sudah upload foto)..."
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="issues">Kendala Lapangan (opsional)</Label>
                  <Textarea
                    id="issues"
                    placeholder="Tulis kendala cuaca, material, atau alat jika ada..."
                    value={issues}
                    onChange={(e) => setIssues(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>Foto Progres + GPS Kamera Langsung (opsional)</Label>
                  <LiveCameraCapture
                    branchName={user.branchName}
                    subjectLabel={`Laporan: ${user.fullName}`}
                    includeGps
                    defaultFacingMode="environment"
                    previewUrl={reportPhotoPreview}
                    sizeKb={reportPhotoKb}
                    buttonLabel="Buka Kamera untuk Foto Progres"
                    retakeLabel="Ambil Ulang Foto Progres"
                    onCapture={handleReportCapture}
                    onError={(msg) => setReportFeedback({ type: "err", text: msg })}
                    onBusyChange={setReportMediaBusy}
                  />
                </div>

                <Button
                  type="submit"
                  size="lg"
                  className="w-full"
                  disabled={
                    reportSubmitting ||
                    reportMediaBusy ||
                    !user.branchId ||
                    (!summary.trim() && !reportPhotoFile)
                  }
                >
                  {reportSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Mengirim Laporan...
                    </>
                  ) : reportMediaBusy ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Memproses Foto & Lokasi...
                    </>
                  ) : (
                    "Kirim Laporan Harian"
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}
          </section>

          <section className={tab === "riwayat" ? "space-y-4 lg:col-span-7" : "hidden space-y-4 lg:col-span-7 lg:block"}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-foreground">
                  Riwayat Absensi & Laporan
                </h2>
                <Badge variant="secondary" className="tabular-nums">
                  {attendances.length} absen
                </Badge>
              </div>
              <Button variant="outline" size="sm" onClick={loadAll} disabled={loadingData}>
                <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? "animate-spin" : ""}`} />
                Muat Ulang
              </Button>
            </div>

            {attendances.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-sm text-muted-foreground">
                  {loadingData ? "Memuat riwayat absensi..." : "Belum ada catatan absensi."}
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-2.5">
                {attendances.slice(0, 30).map((att) => (
                  <Card key={att.id}>
                    <CardContent className="flex items-start gap-3 p-3.5">
                      {att.photoUrl ? (
                        <button
                          type="button"
                          onClick={() => setLightboxUrl(att.photoUrl)}
                          aria-label={`Lihat foto absensi ${
                            att.subjectType === "EMPLOYEE"
                              ? att.employeeName || "karyawan"
                              : att.mandorName
                          }`}
                          className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-border bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                        >
                          <img
                            src={att.photoUrl}
                            alt="Foto absen"
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        </button>
                      ) : (
                        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary px-1 text-center text-[10px] text-muted-foreground">
                          Foto dihapus
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {att.subjectType === "EMPLOYEE"
                              ? att.employeeName
                              : `${att.mandorName} (Mandor)`}
                          </p>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {formatWibDateShort(att.date)}
                            </span>
                            {att.date === today && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-9 w-9 text-muted-foreground hover:text-destructive"
                                disabled={deletingAttId === att.id}
                                onClick={() => handleDeleteAttendance(att)}
                                aria-label="Hapus absensi"
                                title="Hapus absensi untuk input ulang"
                              >
                                {deletingAttId === att.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="h-3.5 w-3.5" />
                                )}
                              </Button>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
                          <Badge variant="default">
                            <Clock className="mr-1 h-3 w-3" />
                            Masuk {formatWibTime(att.checkInAt)}
                          </Badge>
                          {att.isHalfDay && (
                            <Badge variant="warning">1/2 Hari</Badge>
                          )}
                          {att.checkOutAt && (
                            <Badge variant="secondary">
                              Lembur {formatWibTime(att.checkOutAt)}
                            </Badge>
                          )}
                          {att.overtimeHours > 0 && (
                            <Badge variant="warning">
                              {att.overtimeHours} jam
                            </Badge>
                          )}
                          {att.checkOutPhotoUrl && (
                            <button
                              type="button"
                              onClick={() => setLightboxUrl(att.checkOutPhotoUrl)}
                              className="text-xs font-semibold text-primary underline underline-offset-2 cursor-pointer"
                            >
                              Foto Lembur
                            </button>
                          )}
                        </div>
                        {att.notes && (
                          <p className="text-xs text-muted-foreground">{att.notes}</p>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}

            {reports.length > 0 && (
              <div className="space-y-2.5 pt-2">
                <h3 className="text-sm font-bold text-foreground">Laporan Harian Terkirim</h3>
                {reports.slice(0, 15).map((rep) => (
                  <Card key={rep.id}>
                    <CardContent className="p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span className="font-semibold text-foreground">{rep.branchName}</span>
                        <div className="flex items-center gap-2">
                          <span className="tabular-nums">{formatWibDateShort(rep.reportDate)}</span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-9 w-9 text-muted-foreground hover:text-destructive"
                            disabled={deletingRepId === rep.id}
                            onClick={() => handleDeleteReport(rep)}
                            aria-label="Hapus laporan harian"
                            title="Hapus laporan untuk input ulang"
                          >
                            {deletingRepId === rep.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        </div>
                      </div>
                      {rep.summary ? (
                        <p className="text-sm text-foreground">{rep.summary}</p>
                      ) : (
                        <p className="text-xs italic text-muted-foreground">
                          Laporan foto tanpa ringkasan teks
                        </p>
                      )}
                      {rep.issues && (
                        <p className="text-xs text-warning">Kendala: {rep.issues}</p>
                      )}
                      {rep.photoUrl && (
                        <button
                          type="button"
                          onClick={() => setLightboxUrl(rep.photoUrl)}
                          className="inline-flex min-h-11 items-center text-xs font-semibold text-primary underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md cursor-pointer"
                        >
                          Lihat Foto Progres
                        </button>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>

      <nav aria-label="Navigasi utama" className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-card lg:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-3">
          <button
            type="button"
            aria-current={tab === "absen" ? "page" : undefined}
            onClick={() => setTab("absen")}
            className={`flex min-h-14 flex-col items-center justify-center gap-1 py-2 text-xs font-semibold cursor-pointer ${
              tab === "absen" ? "text-primary" : "text-muted-foreground"
            }`}
          >
            <Camera className="h-5 w-5" />
            Absensi
          </button>
          <button
            type="button"
            aria-current={tab === "laporan" ? "page" : undefined}
            onClick={() => setTab("laporan")}
            className={`flex min-h-14 flex-col items-center justify-center gap-1 py-2 text-xs font-semibold cursor-pointer ${
              tab === "laporan" ? "text-primary" : "text-muted-foreground"
            }`}
          >
            <ClipboardList className="h-5 w-5" />
            Laporan
          </button>
          <button
            type="button"
            aria-current={tab === "riwayat" ? "page" : undefined}
            onClick={() => setTab("riwayat")}
            className={`flex min-h-14 flex-col items-center justify-center gap-1 py-2 text-xs font-semibold cursor-pointer ${
              tab === "riwayat" ? "text-primary" : "text-muted-foreground"
            }`}
          >
            <History className="h-5 w-5" />
            Riwayat
          </button>
        </div>
      </nav>

      <PhotoLightbox
        src={lightboxUrl}
        alt="Pratinjau foto absensi atau laporan"
        maxWidthClass="max-w-lg"
        onClose={() => setLightboxUrl(null)}
      />

      <ConfirmDialog
        state={confirmState}
        onClose={() => setConfirmState(null)}
      />
    </div>
  );
}
