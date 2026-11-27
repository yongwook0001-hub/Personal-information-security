
/**
 * ============================================================
 * API 클라이언트 (직원 / 관리자 공용)
 * ============================================================
 * USE_MOCK=true  → MockServer
 * USE_MOCK=false → Spring Boot
 */

(function () {
    'use strict';

    const CFG = window.APP_CONFIG;

    class ApiError extends Error {
        constructor(status, message, code) {
            super(message || '요청을 처리하지 못했습니다.');
            this.status = status;
            this.code = code || null;
        }
    }

    /* ============================================================
     * 로그인 세션
     * ============================================================ */

    const PORTAL = location.pathname.includes('/admin/')
        ? 'admin'
        : 'employee';

    const SESSION_KEY = `${CFG.SESSION_KEY}_${PORTAL}`;

    const Session = {
        get() {
            try {
                return JSON.parse(
                    localStorage.getItem(SESSION_KEY)
                ) || null;
            } catch (e) {
                return null;
            }
        },

        set(data) {
            localStorage.setItem(
                SESSION_KEY,
                JSON.stringify(data)
            );
        },

        clear() {
            localStorage.removeItem(SESSION_KEY);
        }
    };

    /* ============================================================
     * 쿼리스트링 생성
     * ============================================================ */

    function qs(params) {
        const p = new URLSearchParams();

        Object.entries(params || {}).forEach(([key, value]) => {
            if (
                value !== undefined &&
                value !== null &&
                value !== ''
            ) {
                p.append(key, value);
            }
        });

        const result = p.toString();

        return result ? `?${result}` : '';
    }

    /* ============================================================
     * 공통 API 요청
     * ============================================================ */

    async function request(method, path, body) {
        const session = Session.get();
        const token = session?.token;

        let res;

        if (CFG.USE_MOCK) {
            res = await window.MockServer.handle(
                method,
                path,
                body,
                token
            );
        } else {
            const headers = {
                'Content-Type': 'application/json'
            };

            if (token) {
                headers.Authorization = `Bearer ${token}`;
            }

            let response;

            try {
                response = await fetch(
                    CFG.API_BASE_URL + path,
                    {
                        method,
                        headers,
                        body: body !== undefined
                            ? JSON.stringify(body)
                            : undefined
                    }
                );
            } catch (e) {
                throw new ApiError(
                    0,
                    '서버에 연결할 수 없습니다. 백엔드 실행 상태를 확인하세요.'
                );
            }

            const text = await response.text();

            let data = null;

            try {
                data = text ? JSON.parse(text) : null;
            } catch (e) {
                data = { message: text };
            }

            res = {
                status: response.status,
                data
            };
        }

        if (res.status >= 200 && res.status < 300) {
            return res.data;
        }

        const message =
            res.data?.message ||
            res.data?.error ||
            `요청 실패 (${res.status})`;

        const code = res.data?.code || null;

        if (
            path !== '/auth/login' &&
            (
                res.status === 401 ||
                code === 'ACCOUNT_DISABLED'
            )
        ) {
            Session.clear();

            if (typeof window.onSessionExpired === 'function') {
                window.onSessionExpired(message);
            }
        }

        throw new ApiError(
            res.status,
            message,
            code
        );
    }

    /* ============================================================
     * API 함수
     * ============================================================ */

    const api = {
        getBlockedRequests: () => request('GET', '/admin/blocked-requests'),
        reviewBlockedRequest: (id, approve, reason) =>
            request('POST', `/admin/blocked-requests/${id}/decision`, { approve, reason }),
        getReviewedRequests: () => request('GET', '/employee/blocked-requests'),
        receiveReviewedResult: (id) => request('POST', `/employee/blocked-requests/${id}/result`),


        /* =========================
         * 인증
         * ========================= */

        async login(username, password) {
            const data = await request(
                'POST',
                '/auth/login',
                { username, password }
            );

            Session.set(data);

            return data;
        },

        logout() {
            Session.clear();
        },

        session() {
            return Session.get();
        },

        /* =========================
         * 직원: 고객 조회
         * ========================= */

        // 전체 고객 목록 (마스킹)
        getCustomers: () =>
            request('GET', '/customers'),

        // 고객 상세 (마스킹)
        getCustomer: (id) =>
            request('GET', `/customers/${id}`),

        // 사유 입력 후 고객 원문 조회
        viewCustomer: (id, reason) =>
            request(
                'POST',
                `/customers/${id}/view`,
                { reason }
            ),

        /* =========================
         * 직원: 고객 CRUD
         * ========================= */

        // 고객 추가
        createCustomer: (payload) =>
            request(
                'POST',
                '/customers',
                payload
            ),

        // 고객 수정
        updateCustomer: (id, payload) =>
            request(
                'PUT',
                `/customers/${id}`,
                payload
            ),

        // 고객 삭제
        deleteCustomer: (id, reason) =>
            request(
                'DELETE',
                `/customers/${id}`,
                { reason }
            ),

        // 고객정보 CSV 다운로드
        downloadCustomer: (id, reason) =>
            request(
                'POST',
                `/customers/${id}/download`,
                { reason }
            ),

        // 선택한 고객 일괄 다운로드
        bulkDownloadCustomers: (ids, reason) =>
            request(
                'POST',
                '/customers/bulk-download',
                { ids, reason }
            ),

        // 선택한 고객 일괄 삭제
        bulkDeleteCustomers: (ids, reason) =>
            request(
                'POST',
                '/customers/bulk-delete',
                { ids, reason }
            ),

        /* =========================
         * 직원: 접근 기록
         * ========================= */

        getMyAccessLogs: (days) =>
            request(
                'GET',
                `/access-logs/me${qs({ days })}`
            ),

        /* =========================
         * 관리자: 대시보드
         * ========================= */

        getAdminStats: (days) =>
            request(
                'GET',
                `/admin/stats${qs({ days })}`
            ),

        /* =========================
         * 관리자: 접근 기록
         * ========================= */

        getAccessLogs: (filter) =>
            request(
                'GET',
                `/admin/access-logs${qs(filter)}`
            ),

        exportAccessLogs: (filter) =>
            request(
                'GET',
                `/admin/access-logs/export${qs(filter)}`
            ),

        /* =========================
         * 관리자: 이상 탐지
         * ========================= */

        getAnomalies: (days) =>
            request(
                'GET',
                `/admin/anomalies${qs({ days })}`
            ),

        /* =========================
         * 관리자: 직원 관리
         * ========================= */

        getOffHoursDemo: () => request('GET', '/admin/settings/off-hours-demo'),
        setOffHoursDemo: (enabled) => request('PUT', '/admin/settings/off-hours-demo', { enabled }),

        addEmployee: (data) => request('POST', '/admin/users', data),
        removeEmployee: (id, reason) => request('DELETE', `/admin/users/${id}`, { reason }),

        getUsers: () =>
            request(
                'GET',
                '/admin/users'
            ),

        deactivateUser: (id, reason) =>
            request(
                'POST',
                `/admin/users/${id}/deactivate`,
                { reason }
            ),

        activateUser: (id, reason) =>
            request(
                'POST',
                `/admin/users/${id}/activate`,
                { reason }
            ),

        /* =========================
         * 관리자: 감사 기록
         * ========================= */

        getAudits: (userId) =>
            request(
                'GET',
                `/admin/audits${qs({ userId })}`
            ),

        /* =========================
         * 관리자: 고객 조회
         * ========================= */

        getAdminCustomer: (id) => request('GET', `/admin/customers/${id}`),

        getAdminCustomers: (q) =>
            request(
                'GET',
                `/admin/customers${qs({ q })}`
            )
    };

    window.api = api;
    window.ApiError = ApiError;

})();
