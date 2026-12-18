import { assertEquals, assertExists, assertRejects } from '@std/assert'
import { sql } from '../db/client.ts'
import { runMigrations } from '../db/migrate.ts'
import { insertOrder } from './order.repo.ts'
import {
  finalizePendingPayment,
  findLatestPaymentByOrderId,
  findPaymentById,
  findPaymentByIdempotencyKey,
  insertPayment,
} from './payment.repo.ts'

const resetDb = async () => {
  await sql`TRUNCATE TABLE payments, order_items, orders, products CASCADE`
}

Deno.test({
  name: 'payment.repo',
  fn: async (t) => {
    await runMigrations()
    await resetDb()

    const order = await insertOrder({ totalCents: 900 })
    let firstPaymentId = ''

    await t.step('insertPayment creates a pending payment', async () => {
      const payment = await insertPayment({
        orderId: order.id,
        amountCents: 900,
        idempotencyKey: 'idem_1',
      })
      assertExists(payment.id)
      assertEquals(payment.order_id, order.id)
      assertEquals(payment.amount_cents, 900)
      assertEquals(payment.status, 'pending')
      assertEquals(payment.idempotency_key, 'idem_1')
      firstPaymentId = payment.id
    })

    await t.step(
      'blocks a second concurrent pending payment for the same order',
      async () => {
        await assertRejects(async () => {
          await insertPayment({ orderId: order.id, amountCents: 900 })
        })
      },
    )

    await t.step(
      'findPaymentById and findPaymentByIdempotencyKey look up payment',
      async () => {
        const byId = await findPaymentById(firstPaymentId)
        assertExists(byId)
        assertEquals(byId.id, firstPaymentId)

        const byKey = await findPaymentByIdempotencyKey('idem_1')
        assertExists(byKey)
        assertEquals(byKey.id, firstPaymentId)

        const missing = await findPaymentById(
          '00000000-0000-0000-0000-000000000000',
        )
        assertEquals(missing, null)
      },
    )

    await t.step(
      'finalizePendingPayment transitions pending -> failed and allows retry',
      async () => {
        const failed = await finalizePendingPayment({
          paymentId: firstPaymentId,
          status: 'failed',
          failureReason: 'Card declined',
        })
        assertExists(failed)
        assertEquals(failed.status, 'failed')
        assertEquals(failed.failure_reason, 'Card declined')

        // Cannot finalize an already-failed payment
        const again = await finalizePendingPayment({
          paymentId: firstPaymentId,
          status: 'paid',
        })
        assertEquals(again, null)

        // Retry creates a new pending payment and finalizes to paid
        const retry = await insertPayment({
          orderId: order.id,
          amountCents: 900,
        })
        const paid = await finalizePendingPayment({
          paymentId: retry.id,
          status: 'paid',
        })
        assertExists(paid)
        assertEquals(paid.status, 'paid')

        const latest = await findLatestPaymentByOrderId(order.id)
        assertExists(latest)
        assertEquals(latest.id, retry.id)

        // Blocks creating a new pending payment once the order is already paid
        await assertRejects(async () => {
          await insertPayment({ orderId: order.id, amountCents: 900 })
        })
      },
    )

    await sql.end()
  },
})
