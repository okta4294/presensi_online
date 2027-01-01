"use client";

import { useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  CheckCircle2,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import type { ConfirmState } from "@/components/ui/confirm-dialog";

const MapPicker = dynamic(
  () => import("@/components/map-picker").then((m) => m.MapPicker),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-56 items-center justify-center rounded-lg border border-border bg-secondary text-xs text-muted-foreground">
        Memuat peta...
      </div>
    ),
  }
);

export interface BranchItem {
  id: number;
  name: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  isActive: boolean;
}

interface AdminBranchesTabProps {
  branches: BranchItem[];
  onNotice: (notice: { type: "ok" | "err"; text: string } | null) => void;
  onConfirm: (state: ConfirmState | null) => void;
  onReload: () => Promise<void>;
}

export function AdminBranchesTab({
  branches,
  onNotice,
  onConfirm,
  onReload,
}: AdminBranchesTabProps) {
  const branchFormRef = useRef<HTMLDivElement | null>(null);
  const branchNameInputRef = useRef<HTMLInputElement | null>(null);

  const [editingBranchId, setEditingBranchId] = useState<number | null>(null);
  const [newBranchName, setNewBranchName] = useState("");
  const [newBranchAddr, setNewBranchAddr] = useState("");
  const [newBranchLat, setNewBranchLat] = useState<number | null>(null);
  const [newBranchLng, setNewBranchLng] = useState<number | null>(null);
  const [savingBranch, setSavingBranch] = useState(false);
  const [deletingBranchId, setDeletingBranchId] = useState<number | null>(null);
  const [mapBusy, setMapBusy] = useState(false);

  function resetBranchForm() {
    setEditingBranchId(null);
    setNewBranchName("");
    setNewBranchAddr("");
    setNewBranchLat(null);
    setNewBranchLng(null);
  }

  function handleStartEditBranch(b: BranchItem) {
    onNotice(null);
    setEditingBranchId(b.id);
    setNewBranchName(b.name);
    setNewBranchAddr(b.address || "");
    setNewBranchLat(b.latitude ?? null);
    setNewBranchLng(b.longitude ?? null);
    requestAnimationFrame(() => {
      branchFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      branchNameInputRef.current?.focus();
    });
  }

  function handleMapPick(lat: number, lng: number, suggestedAddress?: string) {
    setNewBranchLat(lat);
    setNewBranchLng(lng);
    if (suggestedAddress && !newBranchAddr.trim()) {
      setNewBranchAddr(suggestedAddress);
    }
  }

  async function handleSaveBranch(e: React.FormEvent) {
    e.preventDefault();
    if (savingBranch) return;
    onNotice(null);
    setSavingBranch(true);

    const isEditing = editingBranchId !== null;
    try {
      const res = await fetch("/api/branches", {
        method: isEditing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isEditing
            ? {
                id: editingBranchId,
                name: newBranchName,
                address: newBranchAddr,
                latitude: newBranchLat,
                longitude: newBranchLng,
              }
            : {
                name: newBranchName,
                address: newBranchAddr,
                latitude: newBranchLat,
                longitude: newBranchLng,
              }
        ),
      });
      const d = await res.json();
      if (!res.ok) {
        onNotice({
          type: "err",
          text: d.error || (isEditing ? "Gagal mengubah cabang." : "Gagal menambah cabang."),
        });
        return;
      }
      resetBranchForm();
      onNotice({
        type: "ok",
        text: isEditing ? "Data cabang berhasil diperbarui." : "Cabang baru berhasil ditambahkan.",
      });
      await onReload();
    } catch {
      onNotice({ type: "err", text: "Koneksi gagal saat menyimpan cabang. Coba lagi." });
    } finally {
      setSavingBranch(false);
    }
  }

  async function handleToggleBranch(b: BranchItem) {
    await fetch("/api/branches", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: b.id, isActive: !b.isActive }),
    });
    await onReload();
  }

  function handleDeleteBranch(b: BranchItem) {
    if (deletingBranchId !== null) return;
    onConfirm({
      title: "Hapus Cabang Permanen?",
      message: `Hapus cabang "${b.name}" secara permanen? Cabang yang sudah dipakai di absensi atau laporan tidak akan bisa dihapus.`,
      confirmLabel: "Hapus Cabang",
      destructive: true,
      onConfirm: async () => {
        onNotice(null);
        setDeletingBranchId(b.id);
        try {
          const res = await fetch(`/api/branches?id=${b.id}`, {
            method: "DELETE",
          });
          const d = await res.json();
          if (!res.ok) {
            onNotice({ type: "err", text: d.error || "Gagal menghapus cabang." });
            return;
          }
          if (editingBranchId === b.id) {
            resetBranchForm();
          }
          onNotice({ type: "ok", text: `Cabang "${b.name}" berhasil dihapus.` });
          await onReload();
        } catch {
          onNotice({ type: "err", text: "Koneksi gagal saat menghapus cabang." });
        } finally {
          setDeletingBranchId(null);
        }
      },
    });
  }

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <div ref={branchFormRef} className="scroll-mt-28">
        <Card className={editingBranchId ? "ring-2 ring-primary" : undefined}>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>
                {editingBranchId ? "Edit Cabang / Lokasi" : "Tambah Cabang / Lokasi"}
              </CardTitle>
              {editingBranchId && <Badge>Mode Edit</Badge>}
            </div>
            <CardDescription>
              {editingBranchId
                ? "Ubah nama, alamat, atau titik koordinat Maps cabang."
                : "Cabang aktif bisa ditugaskan ke Mandor."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveBranch} className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="bName">Nama Cabang</Label>
                <Input
                  ref={branchNameInputRef}
                  id="bName"
                  placeholder="Contoh: Proyek Selatan"
                  value={newBranchName}
                  onChange={(e) => setNewBranchName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="bAddr">Alamat / Keterangan</Label>
                <Input
                  id="bAddr"
                  placeholder="Alamat singkat lokasi kerja"
                  value={newBranchAddr}
                  onChange={(e) => setNewBranchAddr(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label>Titik Lokasi di Peta</Label>
                  {newBranchLat !== null && newBranchLng !== null && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewBranchLat(null);
                        setNewBranchLng(null);
                      }}
                      className="inline-flex min-h-11 items-center px-2 text-xs font-medium text-muted-foreground hover:text-destructive cursor-pointer"
                    >
                      Hapus Titik
                    </button>
                  )}
                </div>
                <MapPicker
                  latitude={newBranchLat}
                  longitude={newBranchLng}
                  onChange={handleMapPick}
                  onBusyChange={setMapBusy}
                />
                <div className="rounded-lg border border-border bg-secondary/60 px-3 py-2 text-xs tabular-nums">
                  {newBranchLat !== null && newBranchLng !== null ? (
                    <span className="text-foreground">
                      Titik dipilih: <strong>{newBranchLat}, {newBranchLng}</strong>
                    </span>
                  ) : (
                    <span className="text-muted-foreground">
                      Belum ada titik dipilih — geser peta, cari alamat, atau tekan GPS.
                    </span>
                  )}
                </div>
              </div>
              <div className="flex gap-2">
                <Button type="submit" className="flex-1" disabled={savingBranch || mapBusy}>
                  {savingBranch ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {editingBranchId ? "Memperbarui..." : "Menyimpan..."}
                    </>
                  ) : mapBusy ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Mengambil Lokasi...
                    </>
                  ) : editingBranchId ? (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      Simpan Perubahan
                    </>
                  ) : (
                    <>
                      <Plus className="h-4 w-4" />
                      Simpan Cabang
                    </>
                  )}
                </Button>
                {editingBranchId && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={resetBranchForm}
                    disabled={savingBranch}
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

      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Daftar Cabang ({branches.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {branches.map((b) => (
            <div
              key={b.id}
              className={`flex flex-col gap-3 rounded-lg border p-3 transition-colors sm:flex-row sm:items-center sm:justify-between ${
                editingBranchId === b.id
                  ? "border-primary bg-accent/40"
                  : "border-border"
              }`}
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-foreground">{b.name}</span>
                  <Badge variant={b.isActive ? "default" : "secondary"}>
                    {b.isActive ? "Aktif" : "Nonaktif"}
                  </Badge>
                  {editingBranchId === b.id && (
                    <Badge variant="warning">Sedang Diedit</Badge>
                  )}
                </div>
                {b.address && (
                  <p className="text-xs text-muted-foreground">{b.address}</p>
                )}
                {b.latitude !== null && b.longitude !== null && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
                    <MapPin className="h-3.5 w-3.5 text-primary shrink-0" />
                    <span>
                      {b.latitude}, {b.longitude}
                    </span>
                    <a
                      href={`https://www.google.com/maps?q=${b.latitude},${b.longitude}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-primary underline underline-offset-2"
                    >
                      Buka Maps
                    </a>
                  </div>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleStartEditBranch(b)}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleToggleBranch(b)}
                >
                  {b.isActive ? "Nonaktifkan" : "Aktifkan"}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={deletingBranchId === b.id}
                  onClick={() => handleDeleteBranch(b)}
                >
                  {deletingBranchId === b.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  Hapus
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
