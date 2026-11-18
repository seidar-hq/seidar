"use client";

// Follows between profiles: counts and the following list are public reads (the API's follows
// table), unfollowing is a signed write by the viewer's wallet (lib/session.ts), so the app never
// asks anyone to sign in just to look at a profile.

import { useCallback, useEffect, useState } from "react";
import { useAlerts } from "@/components/common/Alerts";
import { publicJson, authJson } from "@/lib/session";
import { useWallet } from "@/wallet/WalletContext";

type CountsResp = {
  ok?: boolean;
  followers?: number;
  following?: number;
  isFollowing?: boolean;
  notify?: boolean;
  error?: string;
};
type ListResp = { ok?: boolean; people?: FollowPerson[]; error?: string };
type FollowResp = {
  ok?: boolean;
  followers?: number;
  following?: number;
  isFollowing?: boolean;
  notify?: boolean;
  error?: string;
};

export type FollowPerson = { address: string; username: string | null; avatar: string | null };

export type FollowState = {
  followers: number | null;
  following: number | null;
  isFollowing: boolean;
  notify: boolean;
  busy: boolean;
  notifyBusy: boolean;
  toggle: () => Promise<void>;
  toggleNotify: () => Promise<void>;
};

/** Public follow status + signed toggle and trade-alert bell subscription for another wallet. */
export function useFollow(target: string | null): FollowState {
  const { address: viewer, activeWallet, isConnected, openConnectModal } = useWallet();
  const { successAlert, errorAlert } = useAlerts();
  const [followers, setFollowers] = useState<number | null>(null);
  const [following, setFollowing] = useState<number | null>(null);
  const [isFollowing, setIsFollowing] = useState(false);
  const [notify, setNotify] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notifyBusy, setNotifyBusy] = useState(false);

  useEffect(() => {
    setFollowers(null);
    setFollowing(null);
    setIsFollowing(false);
    setNotify(false);
    if (!target) return;
    let live = true;
    const qs = viewer && viewer !== target ? `&viewer=${viewer}` : "";
    void publicJson<CountsResp>(`/api/follows?address=${target}${qs}`).then((r) => {
      if (!live || !r?.ok) return;
      setFollowers(r.followers ?? 0);
      setFollowing(r.following ?? 0);
      setIsFollowing(Boolean(r.isFollowing));
      setNotify(Boolean(r.notify));
    });
    return () => {
      live = false;
    };
  }, [target, viewer]);

  const applyCounts = useCallback((r: FollowResp) => {
    if (typeof r.followers === "number") setFollowers(r.followers);
    if (typeof r.following === "number") setFollowing(r.following);
    if (typeof r.isFollowing === "boolean") setIsFollowing(r.isFollowing);
    if (typeof r.notify === "boolean") setNotify(r.notify);
  }, []);

  const toggle = useCallback(async () => {
    if (!target || busy || notifyBusy) return;
    if (!isConnected || !viewer || !activeWallet) {
      void openConnectModal();
      return;
    }
    if (viewer === target) return;
    setBusy(true);
    try {
      const r = isFollowing
        ? await authJson<FollowResp>(
            viewer,
            activeWallet.walletId,
            `/api/follow?address=${viewer}&target=${target}`,
            { method: "DELETE" },
          )
        : await authJson<FollowResp>(
            viewer,
            activeWallet.walletId,
            `/api/follow?address=${viewer}`,
            {
              method: "PUT",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ target }),
            },
          );
      if (!r.ok) {
        errorAlert({ message: r.error ?? (isFollowing ? "Couldn't unfollow." : "Couldn't follow.") });
        return;
      }
      applyCounts(r);
      successAlert({ message: isFollowing ? "Unfollowed" : "Following" });
    } catch (e) {
      errorAlert({ message: e instanceof Error ? e.message : "Couldn't update follow status." });
    } finally {
      setBusy(false);
    }
  }, [target, busy, notifyBusy, isConnected, viewer, activeWallet, isFollowing, openConnectModal, applyCounts, successAlert, errorAlert]);

  const toggleNotify = useCallback(async () => {
    if (!target || !isFollowing || notifyBusy || busy) return;
    if (!isConnected || !viewer || !activeWallet) {
      void openConnectModal();
      return;
    }
    const next = !notify;
    setNotifyBusy(true);
    try {
      const r = await authJson<FollowResp>(
        viewer,
        activeWallet.walletId,
        `/api/follow/notify?address=${viewer}`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ target, notify: next }),
        },
      );
      if (!r.ok) {
        errorAlert({ message: r.error ?? "Couldn't update trade alerts." });
        return;
      }
      applyCounts(r);
      successAlert({
        message: next
          ? "Trade alerts on — you'll be alerted when this wallet trades"
          : "Trade alerts turned off",
      });
    } catch (e) {
      errorAlert({ message: e instanceof Error ? e.message : "Couldn't update trade alerts." });
    } finally {
      setNotifyBusy(false);
    }
  }, [target, isFollowing, notifyBusy, busy, isConnected, viewer, activeWallet, notify, openConnectModal, applyCounts, successAlert, errorAlert]);

  return { followers, following, isFollowing, notify, busy, notifyBusy, toggle, toggleNotify };
}

/** The wallets `target` follows, plus the following count shown on its own profile. */
export function useFollowing(target: string | null) {
  const { address, activeWallet, isConnected, openConnectModal } = useWallet();
  const { successAlert, errorAlert } = useAlerts();
  const [count, setCount] = useState<number | null>(null);
  const [people, setPeople] = useState<FollowPerson[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    setCount(null);
    setPeople(null);
    setError(null);
    if (!target) return;
    let live = true;
    void publicJson<CountsResp>(`/api/follows?address=${target}`).then((r) => {
      if (live && r?.ok) setCount(r.following ?? 0);
    });
    return () => {
      live = false;
    };
  }, [target]);

  const load = useCallback(async () => {
    if (!target) return;
    setLoading(true);
    setError(null);
    try {
      const r = await publicJson<ListResp>(`/api/following?address=${target}`);
      if (!r?.ok) {
        setError(r?.error ?? "Couldn't load your following.");
        setPeople([]);
        return;
      }
      const list = r.people ?? [];
      setPeople(list);
      setCount((n) => n ?? list.length);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load your following.");
      setPeople([]);
    } finally {
      setLoading(false);
    }
  }, [target]);

  const unfollow = useCallback(
    async (person: FollowPerson) => {
      if (!target || busy) return;
      // Unfollowing is a signed write: with no wallet connected, ask for one first.
      if (!isConnected || !address || !activeWallet) {
        void openConnectModal();
        return;
      }
      setBusy(person.address);
      try {
        const r = await authJson<FollowResp>(
          address,
          activeWallet.walletId,
          `/api/follow?address=${address}&target=${person.address}`,
          { method: "DELETE" },
        );
        if (!r.ok) {
          errorAlert({ message: r.error ?? "Couldn't unfollow." });
          return;
        }
        setPeople((prev) => (prev ? prev.filter((p) => p.address !== person.address) : prev));
        setCount((n) => (n == null ? n : Math.max(0, n - 1)));
        successAlert({ message: "Unfollowed" });
      } catch (e) {
        errorAlert({ message: e instanceof Error ? e.message : "Couldn't unfollow." });
      } finally {
        setBusy(null);
      }
    },
    [target, busy, isConnected, address, activeWallet, openConnectModal, successAlert, errorAlert],
  );

  return { count, people, loading, error, busy, load, unfollow };
}
