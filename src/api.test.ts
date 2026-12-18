import { assertEquals, assertExists } from '@std/assert'
import { sql } from './db/client.ts'
import { runMigrations } from './db/migrate.ts'
import type {
  CheckoutDetailsDto,
  CheckoutLinkDto,
  CreateCheckoutLinkPayload,
  PayCheckoutPayload,
  PaymentDto,
} from './dto/checkout.dto.ts'
import type { CreateOrderPayload, OrderDto } from './dto/order.dto.ts'
import type {
  CreateProductPayload,
  ListProductsDto,
  ProductDto,
} from './dto/product.dto.ts'
import server from './server.ts'

const request = async (
  method: string,
  path: string,
  body?: unknown,
): Promise<Response> => {
  const req = new Request(`http://localhost:8000${path}`, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  return await server.fetch(req)
}

const resetDb = async () => {
  await sql`TRUNCATE TABLE payments, order_items, orders, products CASCADE`
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const pollUntilSettled = async (
  paymentId: string,
  timeoutMs = 1000,
): Promise<PaymentDto> => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const res = await request('GET', `/api/payments?paymentId=${paymentId}`)
    const payment = await res.json() as PaymentDto
    if (payment.status !== 'pending') return payment
    await wait(20)
  }
  throw new Error(`Payment ${paymentId} did not settle within ${timeoutMs}ms`)
}

Deno.test({
  name: 'Merchant Checkout & Payment API (end-to-end)',
  fn: async (t) => {
    await runMigrations()
    await resetDb()

    let coffeeId = ''
    let cookieId = ''
    let giftCardId = ''
    let orderId = ''
    let checkoutToken = ''

    await t.step('Products: create, validate, and list', async () => {
      const coffeeRes = await request('POST', '/api/products', {
        name: 'Coffee',
        priceCents: 350,
        stockQuantity: 10,
      } as CreateProductPayload)
      assertEquals(coffeeRes.status, 201)
      const coffee = await coffeeRes.json() as ProductDto
      coffeeId = coffee.id

      const cookieRes = await request('POST', '/api/products', {
        name: 'Cookie',
        priceCents: 200,
        stockQuantity: 5,
      } as CreateProductPayload)
      assertEquals(cookieRes.status, 201)
      const cookie = await cookieRes.json() as ProductDto
      cookieId = cookie.id

      const giftCardRes = await request('POST', '/api/products', {
        name: 'Digital Gift Card',
        priceCents: 1000,
      } as CreateProductPayload)

      assertEquals(giftCardRes.status, 201)
      const giftCard = await giftCardRes.json() as ProductDto
      assertEquals(giftCard.stockQuantity, undefined)
      giftCardId = giftCard.id

      const invalidRes = await request('POST', '/api/products', {
        name: 'Bad Price',
        priceCents: -10,
      } as CreateProductPayload)
      assertEquals(invalidRes.status, 400)
      await invalidRes.body?.cancel()

      const overflowRes = await request('POST', '/api/products', {
        name: 'Too Expensive',
        priceCents: 3_000_000_000,
      } as CreateProductPayload)
      assertEquals(overflowRes.status, 400)
      await overflowRes.body?.cancel()

      const emptyNameRes = await request('POST', '/api/products', {
        name: '   ',
        priceCents: 100,
      } as CreateProductPayload)
      assertEquals(emptyNameRes.status, 400)
      await emptyNameRes.body?.cancel()

      const listRes = await request('GET', '/api/products')
      assertEquals(listRes.status, 200)
      const list = await listRes.json() as ListProductsDto
      assertEquals(list.products.length, 3)
    })

    await t.step(
      'Orders: compute total, merge duplicate items, and decrement stock',
      async () => {
        const res = await request('POST', '/api/orders', {
          items: [
            { productId: coffeeId.toUpperCase(), quantity: 1 },
            { productId: coffeeId, quantity: 2 },
            { productId: cookieId, quantity: 1 },
            { productId: giftCardId, quantity: 1 },
          ],
        } as CreateOrderPayload)
        assertEquals(res.status, 201)
        const order = await res.json() as OrderDto
        orderId = order.id

        // 3 * 350 + 1 * 200 + 1 * 1000 = 2250
        assertEquals(order.totalCents, 2250)
        assertEquals(order.status, 'pending')
        assertEquals(order.items.length, 3)

        // Verify stock was decremented: Coffee 10 -> 7, Cookie 5 -> 4
        const listRes = await request('GET', '/api/products')
        const { products } = await listRes.json() as ListProductsDto
        const coffee = products.find((product) => product.id === coffeeId)
        const cookie = products.find((product) => product.id === cookieId)
        assertEquals(coffee?.stockQuantity, 7)
        assertEquals(cookie?.stockQuantity, 4)

        // Fetch order by ID
        const getRes = await request('GET', `/api/orders?orderId=${orderId}`)
        assertEquals(getRes.status, 200)
        const fetchedOrder = await getRes.json() as OrderDto
        assertEquals(fetchedOrder.totalCents, 2250)
      },
    )

    await t.step(
      'Orders: reject invalid product, missing product, and insufficient stock',
      async () => {
        const emptyItems = await request('POST', '/api/orders', {
          items: [],
        } as CreateOrderPayload)
        assertEquals(emptyItems.status, 400)
        await emptyItems.body?.cancel()

        const badUuid = await request('POST', '/api/orders', {
          items: [{ productId: 'not-a-uuid', quantity: 1 }],
        } as CreateOrderPayload)
        assertEquals(badUuid.status, 400)
        await badUuid.body?.cancel()

        const missing = await request('POST', '/api/orders', {
          items: [
            {
              productId: '00000000-0000-0000-0000-000000000000',
              quantity: 1,
            },
          ],
        } as CreateOrderPayload)
        assertEquals(missing.status, 404)
        await missing.body?.cancel()

        const noStock = await request('POST', '/api/orders', {
          items: [
            { productId: coffeeId, quantity: 1 },
            { productId: cookieId, quantity: 5 },
          ],
        } as CreateOrderPayload)
        assertEquals(noStock.status, 409)
        await noStock.body?.cancel()

        // Verify rollback: coffee stock must remain 7 after multi-item failure
        const afterRollbackRes = await request('GET', '/api/products')
        const { products } = await afterRollbackRes.json() as ListProductsDto
        const coffee = products.find((product) => product.id === coffeeId)
        assertEquals(coffee?.stockQuantity, 7)

        // Product with 0 stock is valid to create, but ordering it returns 409
        const outOfStockRes = await request('POST', '/api/products', {
          name: 'Sold Out Shirt',
          priceCents: 2000,
          stockQuantity: 0,
        } as CreateProductPayload)
        assertEquals(outOfStockRes.status, 201)
        const outOfStock = await outOfStockRes.json() as ProductDto

        const orderOutOfStockRes = await request('POST', '/api/orders', {
          items: [{ productId: outOfStock.id, quantity: 1 }],
        } as CreateOrderPayload)
        assertEquals(orderOutOfStockRes.status, 409)
        await orderOutOfStockRes.body?.cancel()
      },
    )

    await t.step(
      'Orders: concurrent requests for last unit in stock never oversell',
      async () => {
        const limitedRes = await request('POST', '/api/products', {
          name: 'Limited Mug',
          priceCents: 1500,
          stockQuantity: 1,
        } as CreateProductPayload)
        const limited = await limitedRes.json() as ProductDto

        const [resA, resB] = await Promise.all([
          request('POST', '/api/orders', {
            items: [{ productId: limited.id, quantity: 1 }],
          } as CreateOrderPayload),
          request('POST', '/api/orders', {
            items: [{ productId: limited.id, quantity: 1 }],
          } as CreateOrderPayload),
        ])
        await resA.body?.cancel()
        await resB.body?.cancel()

        const statuses = [resA.status, resB.status].sort()
        assertEquals(statuses, [201, 409])
      },
    )

    await t.step(
      'Checkout & Async Payment: pending -> paid, idempotency, no double payment',
      async () => {
        const linkRes = await request('POST', '/api/checkout', {
          orderId,
        } as CreateCheckoutLinkPayload)
        assertEquals(linkRes.status, 201)
        const link = await linkRes.json() as CheckoutLinkDto
        assertExists(link.checkoutToken)
        assertExists(link.checkoutUrl)
        checkoutToken = link.checkoutToken

        const viewRes = await request(
          'GET',
          `/api/checkout?token=${checkoutToken}`,
        )
        assertEquals(viewRes.status, 200)
        const view = await viewRes.json() as CheckoutDetailsDto
        assertEquals(view.expired, false)
        assertEquals(view.order.id, orderId)

        // Start async payment (including a simultaneous identical idempotent retry)
        const [payRes, concurrentRetryRes] = await Promise.all([
          request('POST', '/api/checkout/pay', {
            token: checkoutToken,
            idempotencyKey: 'pay_idem_001',
            simulateOutcome: 'paid',
          } as PayCheckoutPayload),
          request('POST', '/api/checkout/pay', {
            token: checkoutToken,
            idempotencyKey: 'pay_idem_001',
            simulateOutcome: 'paid',
          } as PayCheckoutPayload),
        ])
        assertEquals(payRes.status, 202)
        assertEquals(concurrentRetryRes.status, 202)
        const pendingPayment = await payRes.json() as PaymentDto
        const concurrentRetry = await concurrentRetryRes.json() as PaymentDto
        assertEquals(pendingPayment.status, 'pending')
        assertEquals(pendingPayment.amountCents, 2250)
        assertEquals(concurrentRetry.id, pendingPayment.id)

        // Cannot regenerate checkout link while a payment is actively pending
        const pendingLinkRes = await request('POST', '/api/checkout', {
          orderId,
        } as CreateCheckoutLinkPayload)
        assertEquals(pendingLinkRes.status, 409)
        await pendingLinkRes.body?.cancel()

        // Sequential idempotent retry returns the same payment
        const retrySameKeyRes = await request('POST', '/api/checkout/pay', {
          token: checkoutToken,
          idempotencyKey: 'pay_idem_001',
          simulateOutcome: 'paid',
        } as PayCheckoutPayload)
        const retrySameKey = await retrySameKeyRes.json() as PaymentDto
        assertEquals(retrySameKey.id, pendingPayment.id)

        // Concurrent duplicate payment without same idempotency key is rejected
        const dupRes = await request('POST', '/api/checkout/pay', {
          token: checkoutToken,
          simulateOutcome: 'paid',
        } as PayCheckoutPayload)
        assertEquals(dupRes.status, 409)
        await dupRes.body?.cancel()

        // Wait for async settlement
        const settled = await pollUntilSettled(pendingPayment.id)
        assertEquals(settled.status, 'paid')

        // Order status is also 'paid'
        const paidOrderRes = await request(
          'GET',
          `/api/orders?orderId=${orderId}`,
        )
        const paidOrder = await paidOrderRes.json() as OrderDto
        assertEquals(paidOrder.status, 'paid')

        // Cannot pay an already-paid order
        const secondPayRes = await request('POST', '/api/checkout/pay', {
          token: checkoutToken,
          simulateOutcome: 'paid',
        } as PayCheckoutPayload)
        assertEquals(secondPayRes.status, 409)
        await secondPayRes.body?.cancel()

        // Cannot generate a new checkout link for an already-paid order
        const newLinkRes = await request('POST', '/api/checkout', {
          orderId,
        } as CreateCheckoutLinkPayload)
        assertEquals(newLinkRes.status, 409)
        await newLinkRes.body?.cancel()
      },
    )

    await t.step(
      'Async Payment: failed payment updates order and allows retry to paid',
      async () => {
        const orderRes = await request('POST', '/api/orders', {
          items: [{ productId: giftCardId, quantity: 1 }],
        } as CreateOrderPayload)
        const retryOrder = await orderRes.json() as OrderDto

        const linkRes = await request('POST', '/api/checkout', {
          orderId: retryOrder.id,
        } as CreateCheckoutLinkPayload)
        const { checkoutToken: retryToken } = await linkRes
          .json() as CheckoutLinkDto

        // Reusing an idempotencyKey from a different order is rejected
        const reusedKeyRes = await request('POST', '/api/checkout/pay', {
          token: retryToken,
          idempotencyKey: 'pay_idem_001',
          simulateOutcome: 'paid',
        } as PayCheckoutPayload)
        assertEquals(reusedKeyRes.status, 409)
        await reusedKeyRes.body?.cancel()

        // First attempt fails asynchronously
        const firstPayRes = await request('POST', '/api/checkout/pay', {
          token: retryToken,
          simulateOutcome: 'failed',
        } as PayCheckoutPayload)
        assertEquals(firstPayRes.status, 202)
        const firstPayment = await firstPayRes.json() as PaymentDto

        const failedPayment = await pollUntilSettled(firstPayment.id)
        assertEquals(failedPayment.status, 'failed')
        assertExists(failedPayment.failureReason)

        const failedOrderRes = await request(
          'GET',
          `/api/orders?orderId=${retryOrder.id}`,
        )
        const failedOrder = await failedOrderRes.json() as OrderDto
        assertEquals(failedOrder.status, 'failed')

        // Retry moves order back to pending and succeeds asynchronously
        const secondPayRes = await request('POST', '/api/checkout/pay', {
          token: retryToken,
          simulateOutcome: 'paid',
        } as PayCheckoutPayload)
        assertEquals(secondPayRes.status, 202)
        const secondPayment = await secondPayRes.json() as PaymentDto

        const retryingOrderRes = await request(
          'GET',
          `/api/orders?orderId=${retryOrder.id}`,
        )
        const retryingOrder = await retryingOrderRes.json() as OrderDto
        assertEquals(retryingOrder.status, 'pending')

        const paidPayment = await pollUntilSettled(secondPayment.id)
        assertEquals(paidPayment.status, 'paid')

        const paidOrderRes = await request(
          'GET',
          `/api/orders?orderId=${retryOrder.id}`,
        )
        const paidOrder = await paidOrderRes.json() as OrderDto
        assertEquals(paidOrder.status, 'paid')
      },
    )

    await t.step('Checkout: expired link returns 410 Gone on pay', async () => {
      const orderRes = await request('POST', '/api/orders', {
        items: [{ productId: giftCardId, quantity: 1 }],
      } as CreateOrderPayload)
      const expiredOrder = await orderRes.json() as OrderDto

      const linkRes = await request('POST', '/api/checkout', {
        orderId: expiredOrder.id,
      } as CreateCheckoutLinkPayload)
      const { checkoutToken: expiredToken } = await linkRes
        .json() as CheckoutLinkDto

      // Backdate expiry in DB to avoid sleeping in test
      await sql`
        UPDATE orders
        SET checkout_expires_at = NOW() - INTERVAL '1 minute'
        WHERE id = ${expiredOrder.id}
      `

      const viewRes = await request(
        'GET',
        `/api/checkout?token=${expiredToken}`,
      )
      const view = await viewRes.json() as CheckoutDetailsDto
      assertEquals(view.expired, true)

      const payRes = await request('POST', '/api/checkout/pay', {
        token: expiredToken,
      } as PayCheckoutPayload)
      assertEquals(payRes.status, 410)
      await payRes.body?.cancel()
    })

    await sql.end()
  },
})
