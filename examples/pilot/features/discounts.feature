Feature: Cart discounts
  A shopper applies a percentage coupon to an open cart.

  @id:discount-never-negative @prove @pattern:bounds
  Rule: A discount never makes the cart total negative and never raises it
    Assumes: the cart total is zero or greater
    Assumes: the percent is from 0 to 100

    Scenario: a full discount
      Given a cart with a total of 50.00
      When the shopper applies a 100 percent coupon
      Then the cart total is 0.00

  @id:discount-takes-percent-off
  Rule: A coupon takes its percent off the cart total, and the new total is rounded down to the cent

    Scenario: ten percent off
      Given a cart with a total of 80.00
      When the shopper applies a 10 percent coupon
      Then the cart total is 72.00

    Scenario: rounding favors the shopper
      Given a cart with a total of 0.99
      When the shopper applies a 50 percent coupon
      Then the cart total is 0.49

  @id:paid-cart-keeps-total
  Rule: A coupon does not change a paid cart

    Scenario: coupon after payment
      Given a cart with a total of 20.00
      And the cart is paid
      When the shopper applies a 10 percent coupon
      Then the cart total is 20.00
