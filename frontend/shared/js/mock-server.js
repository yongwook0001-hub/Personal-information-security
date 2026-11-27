
/** 고객 단위 Mock API 서버 */
(function () {
    'use strict';

    const CFG = window.APP_CONFIG || {};
    const { toLocalISO } = window.MockDB;

    class HttpError extends Error {
        constructor(status, message, code = null) {
            super(message);
            this.status = status;
            this.code = code;
        }
    }

    const ok = (data) => ({ status: 200, data });
    const created = (data) => ({ status: 201, data });
    const parse = (s) => new Date(s);

    const daysAgo = (n) => {
        const d = new Date();
        d.setHours(0, 0, 0, 0);
        d.setDate(d.getDate() - n);
        return d;
    };

    const dayKey = (s) => s.slice(0, 10);

    const maskPhone = (p) =>
        p ? p.replace(/^(\d{3})-\d{3,4}-(\d{4})$/, '$1-****-$2') : p;

    const userById = (db, id) =>
        db.users.find((u) => u.userId === Number(id));

    const customerById = (db, id) =>
        db.customers.find((c) => c.customerId === Number(id));

    function requireCustomer(db, id) {
        const c = customerById(db, id);
        if (!c) throw new HttpError(404, '고객을 찾을 수 없습니다.');
        return c;
    }

    function reasonOf(reason) {
        if (typeof reason !== 'string' || reason.trim().length < 5) {
            throw new HttpError(400, '처리 사유를 5자 이상 입력해야 합니다.');
        }
        return reason.trim();
    }

    function toUserDTO(u) {
        const { password, ...rest } = u;
        return rest;
    }

    function toCustomerDTO(c, reveal = false) {
        return {
            customerId: c.customerId,
            name: c.name,
            phone: reveal ? c.phone : maskPhone(c.phone),
            birthDate: reveal
                ? c.birthDate
                : (c.birthDate ? c.birthDate.slice(0, 4) + '-**-**' : null),
            registeredAt: c.registeredAt
        };
    }

    function toLogDTO(db, l) {
        const u = userById(db, l.userId) || {};
        const c = customerById(db, l.customerId) || {};

        return {
            ...l,
            username: u.username || '',
            userName: u.name || '',
            customerName: l.customerName || c.name || '삭제된 고객'
        };
    }

    function toAuditDTO(db, a) {
        const { auditType, ...fields } = a;
        const notes = a.auditNotes || '';
        const action = notes.startsWith('[자동 차단]') ? 'AUTO_BLOCK'
            : notes.startsWith('[권한 복구]') ? 'ACCESS_RESTORED'
            : notes.startsWith('[권한 해제]') ? 'ACCESS_SUSPENDED'
            : 'LEGACY';
        return {
            ...fields,
            action,
            userName: (userById(db, a.userId) || {}).name || '',
            auditedByName: a.auditedBy == null
                ? '시스템 자동 탐지'
                : (userById(db, a.auditedBy) || {}).name || ''
        };
    }

    function isOffHours(iso) {
        const d = parse(iso);
        const h = d.getHours();

        return d.getDay() === 0 ||
            d.getDay() === 6 ||
            h < (CFG.WORK_HOUR_START ?? 9) ||
            h >= (CFG.WORK_HOUR_END ?? 18);
    }

    /* ============================================================
     * 이상 탐지 규칙
     * ============================================================ */

    const RULES = {
        excessive_access: {
            label: '일일 과다 접근',
            weight: 20,
            desc: '하루 30건 이상 접근'
        },
        abnormal_time: {
            label: '업무시간 외 접근',
            weight: 15,
            desc: '업무시간 외 또는 주말 접근'
        },
        rapid_access: {
            label: '단시간 연속 조회',
            weight: 25,
            desc: '5분 안에 10건 이상 접근'
        },
        bulk_download: {
            label: '대량 다운로드',
            weight: 30,
            desc: '하루 5건 이상 다운로드'
        },
        mass_deletion: {
            label: '반복 고객 삭제',
            weight: 35,
            desc: '10분 안에 3건 이상 삭제 시도'
        }
    };

    function analyzeUser(db, user, logs) {
        const sorted = logs.slice().sort(
            (a, b) => a.accessedAt.localeCompare(b.accessedAt)
        );

        const flags = {};
        const alerts = [];
        const hourly = Array(24).fill(0);

        sorted.forEach((l) => {
            hourly[parse(l.accessedAt).getHours()]++;
        });

        const add = (rule, groups, detail) => {
            if (!groups.length) return;

            const items = groups.flat();
            flags[rule] = groups.length;

            alerts.push({
                rule,
                label: RULES[rule].label,
                description: RULES[rule].desc,
                count: groups.length,
                detail,
                firstAt: items[0]?.accessedAt || null,
                lastAt: items[items.length - 1]?.accessedAt || null,
                logIds: items.slice(0, 50).map((l) => l.logId)
            });
        };

        const byDay = {};

        sorted.forEach((l) => {
            (byDay[dayKey(l.accessedAt)] ||= []).push(l);
        });

        const heavy = Object.entries(byDay).filter(
            ([, a]) => a.length >= 30
        );

        add(
            'excessive_access',
            heavy.map(([, a]) => a),
            heavy.map(([d, a]) => `${d} ${a.length}건`).join(', ')
        );

        const off = sorted.filter(
            (l) => isOffHours(l.accessedAt)
        );

        add(
            'abnormal_time',
            off.map((l) => [l]),
            off.length ? `업무시간 외 ${off.length}건` : ''
        );

        function bursts(items, minutes, threshold) {
            const groups = [];

            for (let i = 0; i < items.length;) {
                let j = i + 1;

                while (
                    j < items.length &&
                    parse(items[j].accessedAt) -
                    parse(items[i].accessedAt) <= minutes * 60000
                ) {
                    j++;
                }

                if (j - i >= threshold) {
                    groups.push(items.slice(i, j));
                    i = j;
                } else {
                    i++;
                }
            }

            return groups;
        }

        add(
            'rapid_access',
            bursts(sorted, 5, 10),
            '5분 안에 10건 이상'
        );

        const downloadDays = Object.values(byDay)
            .map((a) => a.filter((l) => l.actionType === 'DOWNLOAD'))
            .filter((a) => a.length >= 5);

        add(
            'bulk_download',
            downloadDays,
            '하루 다운로드 5건 이상'
        );

        add(
            'mass_deletion',
            bursts(
                sorted.filter((l) => l.actionType === 'DELETE'),
                10,
                3
            ),
            '10분 안에 삭제 3건 이상'
        );

        let score = 0;

        alerts.forEach((a) => {
            score += RULES[a.rule].weight +
                Math.min(10, Math.max(0, a.count - 1));
        });

        return {
            flags,
            alerts,
            riskScore: Math.min(100, score),
            hourly
        };
    }

    function logsInRange(db, from, to) {
        const a = toLocalISO(from);
        const b = to ? toLocalISO(to) : '9999';

        return db.accessLogs.filter(
            (l) => l.accessedAt >= a && l.accessedAt < b
        );
    }

    /* ============================================================
     * 접근 기록 및 자동 차단
     * ============================================================ */

    function recordAccess(
        db, user, customer, action, reason, meta, blocked = false
    ) {
        const log = {
            logId: db.seq.log++,
            userId: user.userId,
            customerId: customer.customerId,
            customerName: customer.name,
            actionType: action,
            accessReason: reasonOf(reason),
            accessedAt: toLocalISO(new Date()),
            deviceInfo: meta.device || 'Web',
            blocked
        };

        db.accessLogs.push(log);
        return log;
    }

    function checkSecurity(db, user, action, customer, meta) {
        if (user.role === 'ADMIN') return;

        const now = new Date();
        const nowISO = toLocalISO(now);

        const mine = db.accessLogs.filter(
            (l) => l.userId === user.userId && !l.blocked
        );

        const today = mine.filter(
            (l) => dayKey(l.accessedAt) === dayKey(nowISO)
        );

        const within = (minutes) => mine.filter((l) => {
            const t = parse(l.accessedAt).getTime();

            return t >= now.getTime() - minutes * 60000 &&
                t <= now.getTime();
        });

        let rule = null;

        if (isOffHours(nowISO)) {
            rule = 'abnormal_time';
        } else if (today.length >= 29) {
            rule = 'excessive_access';
        } else if (within(5).length >= 9) {
            rule = 'rapid_access';
        } else if (
            action === 'DOWNLOAD' &&
            today.filter(
                (l) => l.actionType === 'DOWNLOAD'
            ).length >= 4
        ) {
            rule = 'bulk_download';
        } else if (
            action === 'DELETE' &&
            within(10).filter(
                (l) => l.actionType === 'DELETE'
            ).length >= 2
        ) {
            rule = 'mass_deletion';
        }

        if (!rule) return;

        recordAccess(
            db,
            user,
            customer,
            action,
            `[차단된 시도] ${RULES[rule].label}`,
            meta,
            true
        );

        user.isActive = false;

        db.audits.push({
            auditId: db.seq.audit++,
            userId: user.userId,
            auditPeriodStart: toLocalISO(daysAgo(6)),
            auditPeriodEnd: nowISO,
            auditType: 'INVESTIGATION',
            accessCount: mine.length + 1,
            alertFlags: { [rule]: 1 },
            auditNotes: `[자동 차단] ${RULES[rule].label}`,
            auditedAt: nowISO,
            auditedBy: null
        });

        window.MockDB.save();

        throw new HttpError(
            403,
            `이상행위가 감지되어 접근 권한이 자동 해제되었습니다. 사유: ${RULES[rule].label}`,
            'ACCOUNT_DISABLED'
        );
    }

    /* ============================================================
     * 고객 입력 검증
     * ============================================================ */

    function validateCustomer(body) {
        const name = String(body.name || '').trim();
        const phone = String(body.phone || '').trim();
        const birthDate = String(body.birthDate || '').trim();

        if (!name) {
            throw new HttpError(400, '고객 이름을 입력하세요.');
        }

        if (!/^010-\d{4}-\d{4}$/.test(phone)) {
            throw new HttpError(
                400,
                '전화번호는 010-0000-0000 형식으로 입력하세요.'
            );
        }

        if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) {
            throw new HttpError(
                400,
                '생년월일은 YYYY-MM-DD 형식으로 입력하세요.'
            );
        }

        const d = new Date(birthDate + 'T00:00:00');

        if (
            Number.isNaN(d.getTime()) ||
            d.getFullYear() !== +birthDate.slice(0, 4) ||
            d.getMonth() + 1 !== +birthDate.slice(5, 7) ||
            d.getDate() !== +birthDate.slice(8, 10) ||
            d > new Date()
        ) {
            throw new HttpError(
                400,
                '올바른 생년월일을 입력하세요.'
            );
        }

        return { name, phone, birthDate };
    }

    function checkDuplicate(db, phone, excludeId = null) {
        if (
            db.customers.some(
                (c) => c.phone === phone &&
                    c.customerId !== excludeId
            )
        ) {
            throw new HttpError(
                409,
                '이미 등록된 전화번호입니다.'
            );
        }
    }

    /* ============================================================
     * API 라우터
     * ============================================================ */

    const routes = [];

    function route(method, path, auth, handler) {
        const keys = [];

        const re = new RegExp(
            '^' + path.replace(/:(\w+)/g, (_, k) => {
                keys.push(k);
                return '([^/]+)';
            }) + '$'
        );

        routes.push({ method, re, keys, auth, handler });
    }

    /* ===== 로그인 ===== */

    route('POST', '/auth/login', null, ({ db, body }) => {
        const u = db.users.find(
            (x) => x.username === String(body.username || '').trim()
        );

        if (!u || u.password !== body.password) {
            throw new HttpError(
                401,
                '아이디 또는 비밀번호가 올바르지 않습니다.'
            );
        }

        if (!u.isActive) {
            throw new HttpError(
                403,
                '접근 권한이 해제된 계정입니다.',
                'ACCOUNT_DISABLED'
            );
        }

        return ok({
            token: `mock-token-${u.userId}`,
            userId: u.userId,
            username: u.username,
            name: u.name,
            position: u.position,
            role: u.role
        });
    });

    /* ===== 고객 목록 및 상세 ===== */

    route('GET', '/customers', 'ANY', ({ db }) =>
        ok(
            db.customers.slice()
                .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
                .map((c) => toCustomerDTO(c))
        )
    );

    route('GET', '/customers/:id', 'ANY', ({ db, params }) =>
        ok(toCustomerDTO(requireCustomer(db, params.id)))
    );

    /* ===== 고객 원문 조회 ===== */

    route(
        'POST',
        '/customers/:id/view',
        'ANY',
        ({ db, params, body, user, meta }) => {
            const c = requireCustomer(db, params.id);
            const reason = reasonOf(body.reason);

            checkSecurity(db, user, 'VIEW', c, meta);

            const log = recordAccess(
                db, user, c, 'VIEW', reason, meta
            );

            return ok({
                ...toCustomerDTO(c, true),
                logId: log.logId,
                revealSeconds: CFG.REVEAL_SECONDS || 30
            });
        }
    );

    /* ===== 고객 추가 ===== */

    route(
        'POST',
        '/customers',
        'ANY',
        ({ db, body, user, meta }) => {
            const data = validateCustomer(body);
            const reason = reasonOf(
                body.reason || '신규 고객 등록'
            );

            checkDuplicate(db, data.phone);

            const c = {
                customerId: db.seq.customer,
                ...data,
                registeredAt: toLocalISO(new Date())
            };

            checkSecurity(db, user, 'CREATE', c, meta);

            db.seq.customer++;
            db.customers.push(c);

            recordAccess(
                db, user, c, 'CREATE', reason, meta
            );

            return created(toCustomerDTO(c));
        }
    );

    /* ===== 고객 수정 ===== */

    route(
        'PUT',
        '/customers/:id',
        'ANY',
        ({ db, params, body, user, meta }) => {
            const c = requireCustomer(db, params.id);
            const data = validateCustomer(body);
            const reason = reasonOf(body.reason);

            checkDuplicate(db, data.phone, c.customerId);
            checkSecurity(db, user, 'EDIT', c, meta);

            db.accessLogs.forEach((l) => {
                if (
                    l.customerId === c.customerId &&
                    !l.customerName
                ) {
                    l.customerName = c.name;
                }
            });

            Object.assign(c, data);

            recordAccess(
                db, user, c, 'EDIT', reason, meta
            );

            return ok(toCustomerDTO(c));
        }
    );

    /* ===== 고객 삭제 ===== */

    route(
        'DELETE',
        '/customers/:id',
        'ANY',
        ({ db, params, body, user, meta }) => {
            const c = requireCustomer(db, params.id);
            const reason = reasonOf(body.reason);

            checkSecurity(db, user, 'DELETE', c, meta);

            const log = recordAccess(
                db, user, c, 'DELETE', reason, meta
            );

            db.customers = db.customers.filter(
                (x) => x.customerId !== c.customerId
            );

            return ok({
                message: '고객정보가 삭제되었습니다.',
                customerId: c.customerId,
                logId: log.logId
            });
        }
    );

    /* ===== 고객 다운로드 ===== */

    route(
        'POST',
        '/customers/:id/download',
        'ANY',
        ({ db, params, body, user, meta }) => {
            const c = requireCustomer(db, params.id);
            const reason = reasonOf(body.reason);

            checkSecurity(db, user, 'DOWNLOAD', c, meta);

            const log = recordAccess(
                db, user, c, 'DOWNLOAD', reason, meta
            );

            const content = window.UI.toCSV(
                [
                    '고객번호',
                    '이름',
                    '전화번호',
                    '생년월일',
                    '다운로드사유',
                    '다운로드시각',
                    '처리자'
                ],
                [[
                    c.customerId,
                    c.name,
                    c.phone,
                    c.birthDate,
                    log.accessReason,
                    log.accessedAt,
                    user.name
                ]]
            );

            return ok({
                fileName:
                    `customer_${c.customerId}_${log.logId}.csv`,
                mimeType: 'text/csv;charset=utf-8',
                content,
                logId: log.logId
            });
        }
    );

    /* ============================================================
     * 고객 일괄 처리: 공통 검증 및 이상 탐지
     * ============================================================ */

    function prepareBulkCustomers(db, body) {
        const ids = body.ids;

        if (!Array.isArray(ids) || ids.length === 0) {
            throw new HttpError(400, '처리할 고객을 선택하세요.');
        }

        if (
            ids.some((id) => !Number.isSafeInteger(Number(id))) ||
            new Set(ids.map(Number)).size !== ids.length
        ) {
            throw new HttpError(400, '고객번호가 올바르지 않습니다.');
        }

        const reason = reasonOf(body.reason);
        const customers = ids.map((id) =>
            requireCustomer(db, Number(id))
        );

        return { customers, reason };
    }

    function checkBulkSecurity(
        db, user, action, customers, meta
    ) {
        if (user.role === 'ADMIN') return;

        const now = new Date();
        const nowISO = toLocalISO(now);

        const mine = db.accessLogs.filter(
            (l) => l.userId === user.userId && !l.blocked
        );

        const today = mine.filter(
            (l) => dayKey(l.accessedAt) === dayKey(nowISO)
        );

        const within = (minutes) => mine.filter((l) => {
            const time = parse(l.accessedAt).getTime();

            return time >= now.getTime() - minutes * 60000 &&
                   time <= now.getTime();
        });

        const count = customers.length;
        let rule = null;

        // 기존 단건 처리와 동일한 우선순위
        if (isOffHours(nowISO)) {
            rule = 'abnormal_time';
        } else if (today.length + count >= 30) {
            rule = 'excessive_access';
        } else if (within(5).length + count >= 10) {
            rule = 'rapid_access';
        } else if (
            action === 'DOWNLOAD' &&
            today.filter(
                (l) => l.actionType === 'DOWNLOAD'
            ).length + count >= 5
        ) {
            rule = 'bulk_download';
        } else if (
            action === 'DELETE' &&
            within(10).filter(
                (l) => l.actionType === 'DELETE'
            ).length + count >= 3
        ) {
            rule = 'mass_deletion';
        }

        if (!rule) return;

        // 차단된 시도를 고객별로 기록한다.
        customers.forEach((customer) => {
            recordAccess(
                db,
                user,
                customer,
                action,
                `[차단된 일괄 시도] ${RULES[rule].label}`,
                meta,
                true
            );
        });

        user.isActive = false;

        db.audits.push({
            auditId: db.seq.audit++,
            userId: user.userId,
            auditPeriodStart: toLocalISO(daysAgo(6)),
            auditPeriodEnd: nowISO,
            auditType: 'INVESTIGATION',
            accessCount: mine.length + count,
            alertFlags: { [rule]: 1 },
            auditNotes:
                `[자동 차단] ${RULES[rule].label} ` +
                `(일괄 ${action === 'DOWNLOAD' ? '다운로드' : '삭제'} ` +
                `${count}명 시도)`,
            auditedAt: nowISO,
            auditedBy: null
        });

        // 예외가 발생해도 차단 기록은 유지
        window.MockDB.save();

        throw new HttpError(
            403,
            `이상행위가 감지되어 접근 권한이 자동 해제되었습니다. ` +
            `사유: ${RULES[rule].label}`,
            'ACCOUNT_DISABLED'
        );
    }

        /* ============================================================
        * 선택 고객 일괄 다운로드
        * ============================================================ */

        route(
            'POST',
            '/customers/bulk-download',
            'ANY',
            ({ db, body, user, meta }) => {
                const { customers, reason } =
                    prepareBulkCustomers(db, body);

                // 다운로드 전에 선택한 전체 고객을 검사
                checkBulkSecurity(
                    db, user, 'DOWNLOAD', customers, meta
                );

                const rows = customers.map((customer) => {
                    const log = recordAccess(
                        db,
                        user,
                        customer,
                        'DOWNLOAD',
                        reason,
                        meta
                    );

                    return [
                        customer.customerId,
                        customer.name,
                        customer.phone,
                        customer.birthDate,
                        log.accessReason,
                        log.accessedAt,
                        user.name
                    ];
                });

                const content = window.UI.toCSV(
                    [
                        '고객번호',
                        '이름',
                        '전화번호',
                        '생년월일',
                        '다운로드사유',
                        '다운로드시각',
                        '처리자'
                    ],
                    rows
                );

                return ok({
                    fileName:
                        `customers_bulk_${Date.now()}.csv`,
                    mimeType: 'text/csv;charset=utf-8',
                    content,
                    count: customers.length
                });
            }
        );

        /* ============================================================
        * 선택 고객 일괄 삭제
        * ============================================================ */

        route(
            'POST',
            '/customers/bulk-delete',
            'ANY',
            ({ db, body, user, meta }) => {
                const { customers, reason } =
                    prepareBulkCustomers(db, body);

                // 삭제 전에 선택한 전체 고객을 검사
                checkBulkSecurity(
                    db, user, 'DELETE', customers, meta
                );

                const ids = new Set(
                    customers.map((c) => c.customerId)
                );

                customers.forEach((customer) => {
                    recordAccess(
                        db,
                        user,
                        customer,
                        'DELETE',
                        reason,
                        meta
                    );
                });

                // 보안 검사와 기록이 끝난 뒤 일괄 삭제
                db.customers = db.customers.filter(
                    (customer) => !ids.has(customer.customerId)
                );

                return ok({
                    message:
                        `${customers.length}명의 고객정보가 삭제되었습니다.`,
                    count: customers.length,
                    customerIds: [...ids]
                });
            }
        );


    /* ===== 직원 본인 접근 기록 ===== */

    route(
        'GET',
        '/access-logs/me',
        'ANY',
        ({ db, user, query }) => {
            const days = +query.days || 30;

            return ok(
                logsInRange(db, daysAgo(days - 1))
                    .filter((l) => l.userId === user.userId)
                    .sort((a, b) =>
                        b.accessedAt.localeCompare(a.accessedAt)
                    )
                    .map((l) => toLogDTO(db, l))
            );
        }
    );

    /* ============================================================
     * 관리자 대시보드
     * ============================================================ */

    route(
        'GET',
        '/admin/stats',
        'ADMIN',
        ({ db, query }) => {
            const days = +query.days || 14;
            const range = logsInRange(db, daysAgo(days - 1));
            const today = logsInRange(db, daysAgo(0));

            const daily = [];

            for (let i = days - 1; i >= 0; i--) {
                const key = dayKey(toLocalISO(daysAgo(i)));

                const arr = range.filter(
                    (l) => dayKey(l.accessedAt) === key
                );

                daily.push({
                    date: key,
                    count: arr.length,
                    offHours: arr.filter(
                        (l) => isOffHours(l.accessedAt)
                    ).length
                });
            }

            const hourly = Array(24).fill(0);

            range.forEach((l) => {
                hourly[parse(l.accessedAt).getHours()]++;
            });

            const byAction = {};

            range.forEach((l) => {
                byAction[l.actionType] =
                    (byAction[l.actionType] || 0) + 1;
            });

            const typeBreakdown = Object.entries(byAction)
                .map(([infoType, count]) => ({
                    infoType,
                    count,
                    sensitivityLevel: 0
                }));

            const byUser = {};

            range.forEach((l) => {
                byUser[l.userId] =
                    (byUser[l.userId] || 0) + 1;
            });

            const topUsers = Object.entries(byUser)
                .map(([id, count]) => ({
                    userId: +id,
                    name: (userById(db, id) || {}).name ||
                        '알 수 없음',
                    count
                }))
                .sort((a, b) => b.count - a.count)
                .slice(0, 6);

            const recent7 = logsInRange(db, daysAgo(6));

            const flaggedUsers = db.users.filter(
                (u) =>
                    u.role === 'EMPLOYEE' &&
                    (
                        analyzeUser(
                            db,
                            u,
                            recent7.filter(
                                (l) => l.userId === u.userId
                            )
                        ).riskScore > 0 ||
                        !u.isActive
                    )
            ).length;

            return ok({
                today: {
                    total: today.length,
                    highSensitivity: 0,
                    offHours: today.filter(
                        (l) => isOffHours(l.accessedAt)
                    ).length,
                    downloads: today.filter(
                        (l) => l.actionType === 'DOWNLOAD'
                    ).length
                },
                periodTotal: range.length,
                activeUsers: db.users.filter(
                    (u) => u.role === 'EMPLOYEE' && u.isActive
                ).length,
                inactiveUsers: db.users.filter(
                    (u) => u.role === 'EMPLOYEE' && !u.isActive
                ).length,
                pendingDeletions: 0,
                flaggedUsers,
                daily,
                hourly,
                typeBreakdown,
                topUsers,
                recentHighRisk: range.filter(
                    (l) =>
                        l.blocked ||
                        isOffHours(l.accessedAt) ||
                        l.actionType === 'DOWNLOAD'
                )
                    .sort((a, b) =>
                        b.accessedAt.localeCompare(a.accessedAt)
                    )
                    .slice(0, 8)
                    .map((l) => toLogDTO(db, l))
            });
        }
    );

    /* ============================================================
     * 관리자 접근 기록
     * ============================================================ */

    function filterLogs(db, query) {
        let list = db.accessLogs.slice();

        if (query.userId) {
            list = list.filter(
                (l) => l.userId === +query.userId
            );
        }

        if (query.customerId) {
            list = list.filter(
                (l) => l.customerId === +query.customerId
            );
        }

        if (query.action) {
            list = list.filter(
                (l) => l.actionType === query.action
            );
        }

        if (query.from) {
            list = list.filter(
                (l) => l.accessedAt >= query.from
            );
        }

        if (query.to) {
            list = list.filter(
                (l) => l.accessedAt < query.to + 'T99'
            );
        }

        if (query.offHours === 'true') {
            list = list.filter(
                (l) => isOffHours(l.accessedAt)
            );
        }

        if (query.logIds) {
            const ids = new Set(
                String(query.logIds).split(',').map(Number)
            );

            list = list.filter(
                (l) => ids.has(l.logId)
            );
        }

        let dto = list
            .sort((a, b) =>
                b.accessedAt.localeCompare(a.accessedAt)
            )
            .map((l) => toLogDTO(db, l));

        if (query.q) {
            const q = query.q.trim();

            dto = dto.filter(
                (d) =>
                    (d.customerName || '').includes(q) ||
                    (d.accessReason || '').includes(q) ||
                    (d.userName || '').includes(q)
            );
        }

        return dto;
    }

    route(
        'GET',
        '/admin/access-logs',
        'ADMIN',
        ({ db, query }) => {
            const dto = filterLogs(db, query);
            const size = Math.max(1, +query.size || 20);
            const page = Math.max(0, +query.page || 0);

            return ok({
                content: dto.slice(
                    page * size,
                    page * size + size
                ),
                totalElements: dto.length,
                totalPages: Math.max(
                    1,
                    Math.ceil(dto.length / size)
                ),
                number: page,
                size
            });
        }
    );

    route(
        'GET',
        '/admin/access-logs/export',
        'ADMIN',
        ({ db, query }) => ok(filterLogs(db, query))
    );

    /* ===== 관리자 이상 탐지 ===== */

    route(
        'GET',
        '/admin/anomalies',
        'ADMIN',
        ({ db, query }) => {
            const days = +query.days || 7;
            const range = logsInRange(
                db,
                daysAgo(days - 1)
            );

            const users = db.users
                .filter((u) => u.role === 'EMPLOYEE')
                .map((u) => {
                    const mine = range.filter(
                        (l) => l.userId === u.userId
                    );

                    return {
                        userId: u.userId,
                        username: u.username,
                        name: u.name,
                        position: u.position,
                        isActive: u.isActive,
                        accessCount: mine.length,
                        ...analyzeUser(db, u, mine)
                    };
                })
                .sort(
                    (a, b) =>
                        b.riskScore - a.riskScore ||
                        b.accessCount - a.accessCount
                );

            return ok({
                days,
                rules: RULES,
                users
            });
        }
    );

    /* ===== 관리자 직원 관리 ===== */

    route(
        'GET',
        '/admin/users',
        'ADMIN',
        ({ db }) => {
            const recent7 = logsInRange(
                db,
                daysAgo(6)
            );

            return ok(
                db.users.map((u) => {
                    const mine = recent7.filter(
                        (l) => l.userId === u.userId
                    );

                    const all = db.accessLogs.filter(
                        (l) => l.userId === u.userId
                    );

                    const last = all.reduce(
                        (m, l) =>
                            l.accessedAt > m
                                ? l.accessedAt
                                : m,
                        ''
                    );

                    return {
                        ...toUserDTO(u),
                        accessCount7d: mine.length,
                        lastAccessAt: last || null,
                        riskScore: u.role === 'EMPLOYEE'
                            ? analyzeUser(db, u, mine).riskScore
                            : 0
                    };
                })
            );
        }
    );

    function setActive(
        db, admin, userId, active, reason
    ) {
        const u = userById(db, userId);

        if (!u) {
            throw new HttpError(
                404,
                '직원을 찾을 수 없습니다.'
            );
        }

        if (u.role === 'ADMIN') {
            throw new HttpError(
                400,
                '총괄책임자 계정은 변경할 수 없습니다.'
            );
        }

        const why = reasonOf(reason);

        u.isActive = active;

        const now = new Date();

        const recent7 = logsInRange(
            db,
            daysAgo(6)
        ).filter(
            (l) => l.userId === u.userId
        );

        db.audits.push({
            auditId: db.seq.audit++,
            userId: u.userId,
            auditPeriodStart: toLocalISO(daysAgo(6)),
            auditPeriodEnd: toLocalISO(now),
            auditType: 'INVESTIGATION',
            accessCount: recent7.length,
            alertFlags:
                analyzeUser(db, u, recent7).flags,
            auditNotes:
                `[${active ? '권한 복구' : '권한 해제'}] ${why}`,
            auditedAt: toLocalISO(now),
            auditedBy: admin.userId
        });

        return toUserDTO(u);
    }

    route(
        'POST',
        '/admin/users/:id/deactivate',
        'ADMIN',
        ({ db, params, body, user }) =>
            ok(
                setActive(
                    db,
                    user,
                    params.id,
                    false,
                    body.reason
                )
            )
    );

    route(
        'POST',
        '/admin/users/:id/activate',
        'ADMIN',
        ({ db, params, body, user }) =>
            ok(
                setActive(
                    db,
                    user,
                    params.id,
                    true,
                    body.reason
                )
            )
    );

    /* ===== 관리자 감사 기록 ===== */

    route(
        'GET',
        '/admin/audits',
        'ADMIN',
        ({ db, query }) =>
            ok(
                db.audits
                    .filter(
                        (a) =>
                            !query.userId ||
                            a.userId === +query.userId
                    )
                    .sort((a, b) =>
                        b.auditedAt.localeCompare(a.auditedAt)
                    )
                    .map((a) => toAuditDTO(db, a))
            )
    );

    route('GET', '/admin/customers/:id', 'ADMIN', ({ db, params }) =>
        ok(toCustomerDTO(requireCustomer(db, params.id)))
    );

    /* ===== 관리자 고객 조회 ===== */

    route(
        'GET',
        '/admin/customers',
        'ADMIN',
        ({ db, query }) => {
            const q = String(query.q || '').trim();

            const recent7 = logsInRange(
                db,
                daysAgo(6)
            );

            return ok(
                db.customers
                    .filter(
                        (c) =>
                            !q ||
                            c.name.includes(q) ||
                            c.phone.includes(q)
                    )
                    .map((c) => {
                        const mine = recent7.filter(
                            (l) =>
                                l.customerId === c.customerId
                        );

                        const all = db.accessLogs.filter(
                            (l) =>
                                l.customerId === c.customerId
                        );

                        return {
                            ...toCustomerDTO(c),
                            infoCount: 1,
                            accessCount7d: mine.length,
                            distinctUsers7d:
                                new Set(
                                    mine.map((l) => l.userId)
                                ).size,
                            lastAccessAt:
                                all.reduce(
                                    (m, l) =>
                                        l.accessedAt > m
                                            ? l.accessedAt
                                            : m,
                                    ''
                                ) || null
                        };
                    })
                    .sort(
                        (a, b) =>
                            b.accessCount7d - a.accessCount7d
                    )
            );
        }
    );

    /* ============================================================
     * 요청 처리
     * ============================================================ */

    function handle(method, url, body, token) {
        return new Promise((resolve) =>
            setTimeout(() => {
                try {
                    const [path, qs] = url.split('?');

                    const query = Object.fromEntries(
                        new URLSearchParams(qs || '')
                    );

                    const r = routes.find(
                        (x) =>
                            x.method === method &&
                            x.re.test(path)
                    );

                    if (!r) {
                        throw new HttpError(
                            404,
                            `[Mock] 정의되지 않은 API: ${method} ${path}`
                        );
                    }

                    const db = window.MockDB.load();
                    const m = path.match(r.re);
                    const params = {};

                    r.keys.forEach((k, i) => {
                        params[k] =
                            decodeURIComponent(m[i + 1]);
                    });

                    let user = null;

                    if (r.auth) {
                        const id = token &&
                            +String(token).replace(
                                'mock-token-',
                                ''
                            );

                        user = userById(db, id);

                        if (!user) {
                            throw new HttpError(
                                401,
                                '로그인이 필요합니다.'
                            );
                        }

                        if (!user.isActive) {
                            throw new HttpError(
                                403,
                                '접근 권한이 해제된 계정입니다.',
                                'ACCOUNT_DISABLED'
                            );
                        }

                        if (
                            r.auth === 'ADMIN' &&
                            user.role !== 'ADMIN'
                        ) {
                            throw new HttpError(
                                403,
                                '관리자만 사용할 수 있는 기능입니다.'
                            );
                        }
                    }

                    const meta = {
                        device: /Mobile/.test(
                            navigator.userAgent
                        )
                            ? 'Mobile / Browser'
                            : 'Windows 11 / Chrome'
                    };

                    const res = r.handler({
                        db,
                        params,
                        query,
                        body: body || {},
                        user,
                        meta
                    });

                    if (method !== 'GET') {
                        window.MockDB.save();
                    }

                    resolve({
                        status: res.status,
                        data: JSON.parse(
                            JSON.stringify(res.data)
                        )
                    });
                } catch (e) {
                    if (!(e instanceof HttpError)) {
                        console.error('[MockServer]', e);
                    }

                    resolve({
                        status: e.status || 500,
                        data: {
                            message: e.message,
                            code: e.code || null
                        }
                    });
                }
            }, CFG.MOCK_LATENCY_MS || 0)
        );
    }

    window.MockServer = {
        handle,
        RULES
    };
})();
