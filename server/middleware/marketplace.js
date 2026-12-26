const MARKETPLACE_ADMIN_REVIEW = 'MARKETPLACE_ADMIN_REVIEW'
const MARKETPLACE_FINANCE_ADMIN = 'MARKETPLACE_FINANCE_ADMIN'
const MARKETPLACE_PAYOUT_POLICY_ADMIN = 'MARKETPLACE_PAYOUT_POLICY_ADMIN'
const MARKETPLACE_PAYOUT_RECONCILER = 'MARKETPLACE_PAYOUT_RECONCILER'

export async function canSearchMarketplaceEntities(prisma, userId) {
  const activeGlobalGrant = {
    subjectUserId: userId,
    scopeVendorId: null,
    revokedAt: null,
    grantedAt: { lte: new Date() },
  }
  const grants = await Promise.all([
    prisma.marketplacePermissionGrant.findFirst({
      where: { ...activeGlobalGrant, permission: MARKETPLACE_ADMIN_REVIEW },
      select: { id: true },
    }),
    prisma.marketplacePermissionGrant.findFirst({
      where: { ...activeGlobalGrant, permission: MARKETPLACE_FINANCE_ADMIN },
      select: { id: true },
    }),
    prisma.marketplacePermissionGrant.findFirst({
      where: { ...activeGlobalGrant, permission: MARKETPLACE_PAYOUT_RECONCILER },
      select: { id: true },
    }),
  ])
  return grants.filter(Boolean).length === 1
}

function requireMarketplaceAdmin(request, message = 'Marketplace administrator access is required.') {
  if (!request.user?.id) {
    const error = new Error('Sign in to continue.')
    error.status = 401
    throw error
  }
  if (request.user.role !== 'admin') {
    const error = new Error(message)
    error.status = 403
    throw error
  }
}

export function createMarketplacePayoutPolicyAuthorization(prisma) {
  return async function authorizePayoutPolicy(request, _response, next) {
    try {
      requireMarketplaceAdmin(request, 'Marketplace owner permission is required.')
      const activeGlobalGrant = {
          subjectUserId: request.user.id,
          scopeVendorId: null,
          revokedAt: null,
          grantedAt: { lte: new Date() },
      }
      const [grant, financeGrant, reviewGrant, reconciliationGrant] = await Promise.all([
        prisma.marketplacePermissionGrant.findFirst({
          where: { ...activeGlobalGrant, permission: MARKETPLACE_PAYOUT_POLICY_ADMIN },
          select: { id: true },
        }),
        prisma.marketplacePermissionGrant.findFirst({
          where: { ...activeGlobalGrant, permission: MARKETPLACE_FINANCE_ADMIN },
          select: { id: true },
        }),
        prisma.marketplacePermissionGrant.findFirst({
          where: { ...activeGlobalGrant, permission: MARKETPLACE_ADMIN_REVIEW },
          select: { id: true },
        }),
        prisma.marketplacePermissionGrant.findFirst({
          where: { ...activeGlobalGrant, permission: MARKETPLACE_PAYOUT_RECONCILER },
          select: { id: true },
        }),
      ])
      if (!grant || financeGrant || reviewGrant || reconciliationGrant) {
        const error = new Error('Marketplace payout policy permission is required.')
        error.status = 403
        throw error
      }
      next()
    } catch (error) {
      next(error)
    }
  }
}

export function createMarketplacePayoutReconciliationAuthorization(prisma) {
  return async function authorizePayoutReconciliation(request, _response, next) {
    try {
      requireMarketplaceAdmin(request, 'Independent marketplace reconciliation permission is required.')
      const activeGlobalGrant = {
        subjectUserId: request.user.id,
        scopeVendorId: null,
        revokedAt: null,
        grantedAt: { lte: new Date() },
      }
      const [reconciliationGrant, financeGrant, reviewGrant, policyGrant] = await Promise.all([
        prisma.marketplacePermissionGrant.findFirst({
          where: { ...activeGlobalGrant, permission: MARKETPLACE_PAYOUT_RECONCILER },
          select: { id: true },
        }),
        prisma.marketplacePermissionGrant.findFirst({
          where: { ...activeGlobalGrant, permission: MARKETPLACE_FINANCE_ADMIN },
          select: { id: true },
        }),
        prisma.marketplacePermissionGrant.findFirst({
          where: { ...activeGlobalGrant, permission: MARKETPLACE_ADMIN_REVIEW },
          select: { id: true },
        }),
        prisma.marketplacePermissionGrant.findFirst({
          where: { ...activeGlobalGrant, permission: MARKETPLACE_PAYOUT_POLICY_ADMIN },
          select: { id: true },
        }),
      ])
      if (!reconciliationGrant || financeGrant || reviewGrant || policyGrant) {
        const error = new Error('Independent payout reconciliation permission is required.')
        error.status = 403
        throw error
      }
      request.marketplacePayoutPermissions = {
        ...(request.marketplacePayoutPermissions || {}),
        canReconcile: true,
      }
      next()
    } catch (error) {
      next(error)
    }
  }
}

export function createMarketplaceReviewAuthorization(prisma) {
  return async function authorizeReview(request, _response, next) {
    try {
      requireMarketplaceAdmin(request)

      const activeGlobalGrant = {
          subjectUserId: request.user.id,
          scopeVendorId: null,
          revokedAt: null,
          grantedAt: { lte: new Date() },
      }
      const [reviewGrant, financeGrant, reconciliationGrant] = await Promise.all([
        prisma.marketplacePermissionGrant.findFirst({
          where: { ...activeGlobalGrant, permission: MARKETPLACE_ADMIN_REVIEW },
          select: { id: true },
        }),
        prisma.marketplacePermissionGrant.findFirst({
          where: { ...activeGlobalGrant, permission: MARKETPLACE_FINANCE_ADMIN },
          select: { id: true },
        }),
        prisma.marketplacePermissionGrant.findFirst({
          where: { ...activeGlobalGrant, permission: MARKETPLACE_PAYOUT_RECONCILER },
          select: { id: true },
        }),
      ])
      if (!reviewGrant) {
        const error = new Error('Marketplace review permission is required.')
        error.status = 403
        throw error
      }
      if (financeGrant || reconciliationGrant) {
        const error = new Error('Marketplace review, finance, and reconciliation permissions must be assigned to different users.')
        error.status = 403
        throw error
      }

      next()
    } catch (error) {
      next(error)
    }
  }
}

export function createMarketplacePayoutReadAuthorization(prisma) {
  return async function authorizePayoutRead(request, _response, next) {
    try {
      requireMarketplaceAdmin(request)

      const activeGlobalGrant = {
        subjectUserId: request.user.id,
        scopeVendorId: null,
        revokedAt: null,
        grantedAt: { lte: new Date() },
      }
      const grants = await Promise.all([
        prisma.marketplacePermissionGrant.findFirst({
          where: { ...activeGlobalGrant, permission: MARKETPLACE_ADMIN_REVIEW },
          select: { id: true },
        }),
        prisma.marketplacePermissionGrant.findFirst({
          where: { ...activeGlobalGrant, permission: MARKETPLACE_FINANCE_ADMIN },
          select: { id: true },
        }),
        prisma.marketplacePermissionGrant.findFirst({
          where: { ...activeGlobalGrant, permission: MARKETPLACE_PAYOUT_RECONCILER },
          select: { id: true },
        }),
      ])
      if (grants.filter(Boolean).length > 1) {
        const error = new Error('Marketplace review, finance, and reconciliation permissions must be assigned to different users.')
        error.status = 403
        throw error
      }
      if (!grants.some(Boolean)) {
        const error = new Error('Marketplace payout read permission is required.')
        error.status = 403
        throw error
      }

      request.marketplacePayoutPermissions = {
        canPrepare: Boolean(grants[1]),
        canApprove: Boolean(grants[0]),
        canRecord: Boolean(grants[1]),
        canReconcile: Boolean(grants[2]),
      }
      next()
    } catch (error) {
      next(error)
    }
  }
}

export function createMarketplaceFinanceAuthorization(prisma) {
  return async function authorizeFinance(request, _response, next) {
    try {
      requireMarketplaceAdmin(request)

      const activeGlobalGrant = {
          subjectUserId: request.user.id,
          scopeVendorId: null,
          revokedAt: null,
          grantedAt: { lte: new Date() },
      }
      const [financeGrant, reviewGrant, reconciliationGrant] = await Promise.all([
        prisma.marketplacePermissionGrant.findFirst({
          where: { ...activeGlobalGrant, permission: MARKETPLACE_FINANCE_ADMIN },
          select: { id: true },
        }),
        prisma.marketplacePermissionGrant.findFirst({
          where: { ...activeGlobalGrant, permission: MARKETPLACE_ADMIN_REVIEW },
          select: { id: true },
        }),
        prisma.marketplacePermissionGrant.findFirst({
          where: { ...activeGlobalGrant, permission: MARKETPLACE_PAYOUT_RECONCILER },
          select: { id: true },
        }),
      ])
      if (!financeGrant) {
        const error = new Error('Marketplace finance permission is required.')
        error.status = 403
        throw error
      }
      if (reviewGrant || reconciliationGrant) {
        const error = new Error('Marketplace review, finance, and reconciliation permissions must be assigned to different users.')
        error.status = 403
        throw error
      }

      next()
    } catch (error) {
      next(error)
    }
  }
}
