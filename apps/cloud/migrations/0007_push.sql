-- 0002 already owns membership-scoped endpoints with ON DELETE CASCADE.
CREATE INDEX subscriptions_endpoint ON subscriptions(subscription);
