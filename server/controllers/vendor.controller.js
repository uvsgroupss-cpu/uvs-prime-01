import { ZodError, z } from 'zod'

const applicationDataSchema = z.object({
  storeName: z.string().trim().min(2).max(120),
  gstin: z.string().trim().transform((value) => value.toUpperCase()).pipe(
    z.string().regex(/^[0-9A-Z]{15}$/, 'Enter a valid 15-character GSTIN.'),
  ),
  contactDetails: z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
    phone: z.string().trim().regex(/^\+?[0-9]{10,14}$/),
  }).strict(),
}).strict()

const decisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED', 'NEEDS_INFO']),
  reason: z.string().trim().min(1).max(1000),
}).strict()

const listQuerySchema = z.object({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'NEEDS_INFO']).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict()

function requestError(message, status) {
  const error = new Error(message)
  error.status = status
  return error
}

function assertVendorApplicant(request) {
  if (request.user?.role === 'admin') {
    throw requestError('Administrator accounts cannot access vendor applications.', 403)
  }
}

function parseStoredApplicationData(value) {
  try {
    return applicationDataSchema.parse(value)
  } catch (error) {
    if (error instanceof ZodError) {
      throw requestError('The application data is incomplete or invalid.', 409)
    }
    throw error
  }
}

export function createVendorController({ prisma }) {
  return {
    submitApplication: async (request, response) => {
      assertVendorApplicant(request)
      const applicationData = applicationDataSchema.parse(request.body)
      const submittedAt = new Date()

      let application
      try {
        application = await prisma.$transaction(async (tx) => {
          const membership = await tx.vendorMembership.findFirst({
            where: {
              userId: request.user.id,
              role: 'OWNER',
              status: 'ACTIVE',
              revokedAt: null,
              vendor: { is: { status: 'ACTIVE' } },
            },
            select: { id: true },
          })
          if (membership) throw requestError('Your account already has an active vendor membership.', 409)

          const existing = await tx.vendorApplication.findFirst({
            where: { applicantUserId: request.user.id, status: { in: ['PENDING', 'NEEDS_INFO'] } },
            select: { id: true },
          })
          if (existing) throw requestError('You already have an application awaiting review or correction.', 409)

          const created = await tx.vendorApplication.create({
            data: {
              applicantUserId: request.user.id,
              applicationData,
              status: 'PENDING',
              submittedAt,
            },
            select: { id: true, status: true, submittedAt: true, createdAt: true, revision: true },
          })

          await tx.marketplaceAuditLog.create({
            data: {
              actorUserId: request.user.id,
              action: 'vendor_application.submitted',
              targetType: 'VendorApplication',
              targetId: created.id,
              outcome: 'success',
            },
          })

          return created
        }, { isolationLevel: 'Serializable' })
      } catch (error) {
        if (error?.code === 'P2002' || error?.code === 'P2034') {
          throw requestError('You already have an application awaiting review or correction.', 409)
        }
        throw error
      }

      response.status(201).json({ data: application })
    },

    getMyApplication: async (request, response) => {
      assertVendorApplicant(request)
      const application = await prisma.vendorApplication.findFirst({
        where: { applicantUserId: request.user.id },
        orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          vendorId: true,
          status: true,
          applicationData: true,
          submittedAt: true,
          reviewedAt: true,
          decisionReason: true,
          revision: true,
        },
      })
      response.json({ data: application })
    },

    resubmitApplication: async (request, response) => {
      assertVendorApplicant(request)
      const applicationId = z.string().trim().min(1).max(191).parse(request.params.applicationId)
      const applicationData = applicationDataSchema.parse(request.body)
      const submittedAt = new Date()

      const result = await prisma.$transaction(async (tx) => {
        const application = await tx.vendorApplication.findUnique({
          where: { id: applicationId },
          select: { id: true, applicantUserId: true, status: true },
        })
        if (!application || application.applicantUserId !== request.user.id) {
          throw requestError('Vendor application not found.', 404)
        }
        if (application.status !== 'NEEDS_INFO') {
          throw requestError('Only applications awaiting correction can be resubmitted.', 409)
        }

        const updated = await tx.vendorApplication.updateMany({
          where: {
            id: application.id,
            applicantUserId: request.user.id,
            status: 'NEEDS_INFO',
          },
          data: {
            applicationData,
            status: 'PENDING',
            submittedAt,
            reviewerUserId: null,
            reviewedAt: null,
            decisionReason: null,
            revision: { increment: 1 },
          },
        })
        if (updated.count !== 1) {
          throw requestError('This application has changed. Refresh and try again.', 409)
        }

        const current = await tx.vendorApplication.findUnique({
          where: { id: application.id },
          select: { id: true, status: true, submittedAt: true, revision: true },
        })
        await tx.marketplaceAuditLog.create({
          data: {
            actorUserId: request.user.id,
            action: 'vendor_application.corrections_submitted',
            targetType: 'VendorApplication',
            targetId: application.id,
            outcome: 'success',
          },
        })
        return current
      })
      response.json({ data: result })
    },

    listApplications: async (request, response) => {
      const input = listQuerySchema.parse(request.query)
      const where = input.status ? { status: input.status } : {}
      const [items, total] = await Promise.all([
        prisma.vendorApplication.findMany({
          where,
          select: {
            id: true,
            applicantUserId: true,
            vendorId: true,
            status: true,
            applicationData: true,
            submittedAt: true,
            reviewerUserId: true,
            reviewedAt: true,
            decisionReason: true,
            createdAt: true,
          },
          orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
        }),
        prisma.vendorApplication.count({ where }),
      ])

      response.json({
        data: {
          items,
          pagination: {
            page: input.page,
            limit: input.limit,
            total,
            pages: Math.ceil(total / input.limit),
          },
        },
      })
    },

    reviewApplication: async (request, response) => {
      const applicationId = z.string().trim().min(1).max(191).parse(request.params.applicationId)
      const input = decisionSchema.parse(request.body)
      const reviewedAt = new Date()

      const result = await prisma.$transaction(async (tx) => {
        const application = await tx.vendorApplication.findUnique({
          where: { id: applicationId },
          select: {
            id: true,
            applicantUserId: true,
            vendorId: true,
            status: true,
            applicationData: true,
          },
        })
        if (!application) throw requestError('Vendor application not found.', 404)
        if (application.applicantUserId === request.user.id) {
          throw requestError('Applicants cannot review their own applications.', 403)
        }
        if (application.status !== 'PENDING' || application.vendorId) {
          throw requestError('This application has already been reviewed.', 409)
        }
        if (input.decision === 'APPROVED' && !application.applicantUserId) {
          throw requestError('The application has no linked applicant account.', 409)
        }

        const applicationData = input.decision === 'APPROVED'
          ? parseStoredApplicationData(application.applicationData)
          : null
        const claimed = await tx.vendorApplication.updateMany({
          where: { id: application.id, status: 'PENDING', vendorId: null },
          data: {
            status: input.decision,
            reviewerUserId: request.user.id,
            reviewedAt,
            decisionReason: input.reason,
          },
        })
        if (claimed.count !== 1) {
          throw requestError('This application has already been reviewed.', 409)
        }

        let vendor = null
        let membership = null
        if (input.decision === 'APPROVED') {
          vendor = await tx.vendor.create({
            data: {
              kind: 'RETAIL',
              status: 'ACTIVE',
              displayName: applicationData.storeName,
            },
            select: { id: true, displayName: true, status: true },
          })
          membership = await tx.vendorMembership.create({
            data: {
              vendorId: vendor.id,
              userId: application.applicantUserId,
              role: 'OWNER',
              status: 'ACTIVE',
              grantedByUserId: request.user.id,
              grantReason: input.reason,
            },
            select: { id: true, role: true, status: true },
          })
          await tx.vendorApplication.update({
            where: { id: application.id },
            data: { vendorId: vendor.id },
          })
        }

        await tx.marketplaceAuditLog.create({
          data: {
            actorUserId: request.user.id,
            action: input.decision === 'APPROVED'
              ? 'vendor_application.approved'
              : input.decision === 'NEEDS_INFO'
                ? 'vendor_application.corrections_requested'
                : 'vendor_application.rejected',
            targetType: 'VendorApplication',
            targetId: application.id,
            vendorId: vendor?.id ?? null,
            reason: input.reason,
            outcome: 'success',
          },
        })

        return {
          application: {
            id: application.id,
            status: input.decision,
            vendorId: vendor?.id ?? null,
            reviewedAt,
            decisionReason: input.reason,
          },
          vendor,
          membership,
        }
      })

      response.json({ data: result })
    },
  }
}
