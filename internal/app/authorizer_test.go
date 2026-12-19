package app

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"kustos/internal/engine"
	"kustos/internal/platform/fake"
	"kustos/internal/store"
)

func testPlan(t *testing.T, id string) (PlanStore, *Authorizer, string) {
	t.Helper()
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	scanManager, scanID := completedScan(t, planCandidates(), nil, nil)
	store := NewMemoryPlanStore()
	manager := testPlanManager(scanManager, store, id)
	plan, err := manager.Build(context.Background(), engine.PlanRequest{ScanID: scanID, Selected: []string{"c1"}})
	if err != nil {
		t.Fatal(err)
	}
	clock := &fake.Clock{NowTime: now}
	authorizer := NewAuthorizer(store, clock, func() (string, error) { return "tok_fixed", nil })
	_ = clock
	return store, authorizer, plan.ID
}

func TestAuthorizerRequiresExactChallengeAndSingleUseToken(t *testing.T) {
	_, authorizer, planID := testPlan(t, "plan_auth")
	challenge, err := authorizer.Challenge(context.Background(), planID)
	if err != nil {
		t.Fatalf("Challenge() error = %v", err)
	}
	if challenge == "" {
		t.Fatal("Challenge() returned an empty phrase")
	}
	if _, err := authorizer.Confirm(context.Background(), planID, "not the phrase"); !errors.Is(err, ErrInvalidChallenge) {
		t.Fatalf("Confirm(wrong) error = %v, want ErrInvalidChallenge", err)
	}
	// A failed attempt must not consume the challenge.
	token, err := authorizer.Confirm(context.Background(), planID, challenge)
	if err != nil {
		t.Fatalf("Confirm() error = %v", err)
	}
	if token != "tok_fixed" {
		t.Fatalf("token = %q", token)
	}
	gotPlanID, err := authorizer.Consume(context.Background(), token)
	if err != nil {
		t.Fatalf("Consume() error = %v", err)
	}
	if gotPlanID != planID {
		t.Fatalf("Consume() plan = %q, want %q", gotPlanID, planID)
	}
	if _, err := authorizer.Consume(context.Background(), token); !errors.Is(err, ErrTokenNotFound) {
		t.Fatalf("second Consume() error = %v, want ErrTokenNotFound", err)
	}
}

func TestAuthorizerStrictConfirmationUsesDangerousPrefix(t *testing.T) {
	_, authorizer, planID := testPlan(t, "plan_strict")
	authorizer.SetConfirmationLevelProvider(func() string { return store.ConfirmationStrict })
	challenge, err := authorizer.Challenge(context.Background(), planID)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(challenge, "I CONFIRM DANGEROUS ") {
		t.Fatalf("strict challenge = %q", challenge)
	}
	authorizer.Reset()
	if _, err := authorizer.Confirm(context.Background(), planID, challenge); !errors.Is(err, ErrInvalidChallenge) {
		t.Fatalf("Confirm() after Reset = %v, want ErrInvalidChallenge", err)
	}
}

func TestAuthorizerChallengeIsRemovedAfterConfirmation(t *testing.T) {
	_, authorizer, planID := testPlan(t, "plan_consume")
	challenge, err := authorizer.Challenge(context.Background(), planID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := authorizer.Confirm(context.Background(), planID, challenge); err != nil {
		t.Fatal(err)
	}
	if _, err := authorizer.Confirm(context.Background(), planID, challenge); !errors.Is(err, ErrInvalidChallenge) {
		t.Fatalf("reused challenge error = %v, want ErrInvalidChallenge", err)
	}
}

func TestAuthorizerRejectsUnknownPlanAndExpiredToken(t *testing.T) {
	store, authorizer, planID := testPlan(t, "plan_expire")
	if _, err := authorizer.Challenge(context.Background(), "missing"); !errors.Is(err, ErrPlanNotFound) {
		t.Fatalf("Challenge(missing) error = %v, want ErrPlanNotFound", err)
	}
	challenge, err := authorizer.Challenge(context.Background(), planID)
	if err != nil {
		t.Fatal(err)
	}
	token, err := authorizer.Confirm(context.Background(), planID, challenge)
	if err != nil {
		t.Fatal(err)
	}
	clock := authorizer.clock.(*fake.Clock)
	clock.NowTime = clock.NowTime.Add(defaultTokenTTL + time.Minute)
	if _, err := authorizer.Consume(context.Background(), token); !errors.Is(err, ErrTokenExpired) {
		t.Fatalf("Consume(expired) error = %v, want ErrTokenExpired", err)
	}
	if _, err := authorizer.Consume(context.Background(), token); !errors.Is(err, ErrTokenNotFound) {
		t.Fatalf("Consume(after expiry) error = %v, want ErrTokenNotFound", err)
	}
	if _, err := store.Get(planID); err != nil {
		t.Fatalf("plan disappeared: %v", err)
	}
}
