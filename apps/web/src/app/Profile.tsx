"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronRight,
  CircleUserRound,
  History,
  LogOut,
  Ticket,
  LockKeyhole,
} from "lucide-react";
import { api, type User } from "./accountApi";
import "./profile.css";

export function AccountMenu({
  user,
  busy,
  logout,
}: {
  user: User;
  busy: boolean;
  logout: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const close = () => menu.current?.hidePopover();
  return (
    <>
      <button className="nameButton" popoverTarget="account-menu">
        <CircleUserRound />
        <span>{user.name}님</span>
        <ChevronDown />
      </button>
      <div
        id="account-menu"
        ref={menu}
        popover="auto"
        className="accountMenu"
        role="group"
        aria-label="계정 메뉴"
      >
        <Link href="/?step=profile" onClick={close}>
          <CircleUserRound />
          마이페이지
        </Link>
        {user.role === "AUDIENCE" && (
          <>
            <Link href="/?step=history" onClick={close}>
              <History />
              예약 내역
            </Link>
            <Link href="/?step=tickets" onClick={close}>
              <Ticket />내 티켓
            </Link>
          </>
        )}
        <button
          disabled={busy}
          onClick={() => {
            close();
            logout();
          }}
        >
          <LogOut />
          로그아웃
        </button>
      </div>
    </>
  );
}

function PasswordForm({ id }: { id: string }) {
  const form = useRef<HTMLFormElement>(null);
  const change = useMutation({
    mutationFn: async (data: FormData) => {
      const password = data.get("password");
      if (password !== data.get("confirm"))
        throw Error("새 비밀번호가 일치하지 않습니다.");
      await api("auth/password", {
        id,
        current: data.get("current"),
        password,
      });
    },
    onSuccess: () => form.current?.reset(),
  });
  return (
    <details className="passwordPanel">
      <summary>
        <LockKeyhole />
        비밀번호 변경
        <ChevronDown />
      </summary>
      <form
        ref={form}
        onChange={() => change.reset()}
        onSubmit={(e) => {
          e.preventDefault();
          change.mutate(new FormData(e.currentTarget));
        }}
      >
        <fieldset disabled={change.isPending}>
          <label>
            현재 비밀번호
            <input
              name="current"
              type="password"
              required
              autoComplete="current-password"
              maxLength={128}
            />
          </label>
          <label>
            새 비밀번호
            <input
              name="password"
              type="password"
              required
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              placeholder="8~128자"
            />
          </label>
          <label>
            새 비밀번호 확인
            <input
              name="confirm"
              type="password"
              required
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
            />
          </label>
          <button className="primary">비밀번호 저장</button>
        </fieldset>
        {change.isError && <p role="alert">{change.error.message}</p>}
        {change.isSuccess && (
          <p role="status">
            비밀번호를 변경하고 다른 기기에서 로그아웃했습니다.
          </p>
        )}
      </form>
    </details>
  );
}

export function Profile({ user }: { user: User }) {
  const client = useQueryClient();
  const [name, setName] = useState(user.name);
  const demo =
    user.id.startsWith("demo:") ||
    ["guest", "guest2", "host", "staff"].includes(user.id);
  const save = useMutation({
    mutationFn: (value: string) =>
      api<User>("auth/profile", { id: user.id, name: value }),
    onSuccess: async (profile) => {
      await client.cancelQueries({ queryKey: ["me"] });
      client.setQueryData(["me"], (current: User | null | undefined) =>
        current?.id === profile.id ? profile : current,
      );
      setName(profile.name);
    },
  });
  return (
    <div className="myPage">
      <div className="profileCard">
        <div className="identity">
          <span>{Array.from(user.name)[0]}</span>
          <div>
            <h2>{user.name}님</h2>
            <p>
              @{user.username} ·{" "}
              {user.role === "AUDIENCE"
                ? "관객"
                : user.role === "STAFF"
                  ? "입장 담당자"
                  : "기획자"}
            </p>
          </div>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(name.trim());
          }}
        >
          <label htmlFor="profile-name">이름</label>
          <div className="nameField">
            <input
              id="profile-name"
              autoComplete="name"
              required
              maxLength={30}
              disabled={save.isPending}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                save.reset();
              }}
            />
            <button
              className="primary"
              disabled={
                save.isPending || !name.trim() || name.trim() === user.name
              }
            >
              {save.isPending ? "저장 중" : "저장"}
            </button>
          </div>
          {save.isError && <p role="alert">{save.error.message}</p>}
          {save.isSuccess && <p role="status">이름을 저장했습니다.</p>}
        </form>
        {demo ? (
          <p className="demoHint">
            체험 계정의 이름은 로그아웃할 때까지 유지됩니다. 비밀번호 변경은
            개인 계정에서만 가능합니다.
          </p>
        ) : (
          <PasswordForm id={user.id} />
        )}
      </div>
      {user.role === "AUDIENCE" && (
        <div className="bookingLinks">
          <Link href="/?step=tickets">
            <Ticket />
            <div>
              <strong>내 티켓</strong>
              <p>관람 예정 공연과 입장용 QR 코드</p>
            </div>
            <ChevronRight />
          </Link>
          <Link href="/?step=history">
            <History />
            <div>
              <strong>예약 내역</strong>
              <p>날짜와 상태별로 예매 내역 조회</p>
            </div>
            <ChevronRight />
          </Link>
        </div>
      )}
    </div>
  );
}
