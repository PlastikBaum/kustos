package app

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"sync"
	"time"

	"kustos/internal/domain"
	"kustos/internal/engine"
	"kustos/internal/store"
)

const defaultTokenTTL = 10 * time.Minute

var (
	// ErrInvalidChallenge is returned when the confirmation answer does not
	// match the challenge issued for the plan.
	ErrInvalidChallenge = errors.New("confirmation challenge does not match")
	// ErrTokenNotFound is returned for an unknown or already-used token.
	ErrTokenNotFound = errors.New("confirmation token not found")
	// ErrTokenExpired is returned when a token's lifetime has elapsed.
	ErrTokenExpired = errors.New("confirmation token expired")
	// ErrTokenPlanMismatch is returned when a token no longer points at the
	// exact plan content it was issued for.
	ErrTokenPlanMismatch = errors.New("confirmation token plan mismatch")
)

type challengeEntry struct {
	phrase   string
	planHash string
}

type tokenEntry struct {
	planID    string
	planHash  string
	expiresAt time.Time
}

// Authorizer is the minimal challenge/token implementation. It does not
// execute anything; a future executor must consume a token before acting.
type Authorizer struct {
	plans       PlanStore
	clock       engine.Clock
	idGenerator func() (string, error)
	ttl         time.Duration

	mu                sync.Mutex
	challenges        map[string]challengeEntry
	tokens            map[string]tokenEntry
	confirmationLevel func() string
}

// NewAuthorizer creates an in-memory authorizer. A nil clock uses wall time and
// a nil ID generator uses cryptographic random IDs.
func NewAuthorizer(plans PlanStore, clock engine.Clock, idGenerator func() (string, error)) *Authorizer {
	if clock == nil {
		clock = systemClock{}
	}
	if idGenerator == nil {
		idGenerator = randomTokenID
	}
	return &Authorizer{
		plans:       plans,
		clock:       clock,
		idGenerator: idGenerator,
		ttl:         defaultTokenTTL,
		challenges:  make(map[string]challengeEntry),
		tokens:      make(map[string]tokenEntry),
	}
}

var _ engine.Authorizer = (*Authorizer)(nil)

// SetConfirmationLevelProvider controls which confirmation phrase rules future
// challenges use. It does not retroactively change issued challenges/tokens.
func (a *Authorizer) SetConfirmationLevelProvider(provider func() string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.confirmationLevel = provider
}

// Reset clears outstanding challenges and tokens. Callers use it when a policy
// setting changes and older authorization material must no longer be valid.
func (a *Authorizer) Reset() {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.challenges = make(map[string]challengeEntry)
	a.tokens = make(map[string]tokenEntry)
}

// Challenge issues a one-time confirmation phrase for an immutable plan. The
// phrase is displayed to the user and must be typed back to Confirm.
func (a *Authorizer) Challenge(ctx context.Context, planID string) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	plan, err := a.plans.Get(planID)
	if err != nil {
		return "", err
	}
	prefix := "CONFIRM"
	level := store.ConfirmationStandard
	if a.confirmationLevel != nil {
		if configured := a.confirmationLevel(); configured != "" {
			level = configured
		}
	}
	if level == store.ConfirmationStrict {
		prefix = "I CONFIRM DANGEROUS"
	} else {
		switch {
		case plan.RequiresRoot || plan.Risk == domain.RiskDangerous:
			prefix = "I CONFIRM DANGEROUS"
		case plan.Risk == domain.RiskCaution:
			prefix = "CONFIRM PLAN"
		}
	}
	phrase := fmt.Sprintf("%s %s %s", prefix, plan.ID, plan.Hash[:12])
	a.mu.Lock()
	if a.challenges == nil {
		a.challenges = make(map[string]challengeEntry)
	}
	a.challenges[plan.ID] = challengeEntry{phrase: phrase, planHash: plan.Hash}
	a.mu.Unlock()
	return phrase, nil
}

// Confirm validates the typed challenge and mints a single-use token bound to
// the plan ID and plan hash.
func (a *Authorizer) Confirm(ctx context.Context, planID, answer string) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	plan, err := a.plans.Get(planID)
	if err != nil {
		return "", err
	}

	a.mu.Lock()
	defer a.mu.Unlock()
	challenge, ok := a.challenges[plan.ID]
	if !ok || subtle.ConstantTimeCompare([]byte(answer), []byte(challenge.phrase)) != 1 {
		return "", ErrInvalidChallenge
	}
	if challenge.planHash != plan.Hash {
		delete(a.challenges, plan.ID)
		return "", ErrTokenPlanMismatch
	}
	token, err := a.idGenerator()
	if err != nil {
		return "", err
	}
	if a.tokens == nil {
		a.tokens = make(map[string]tokenEntry)
	}
	a.tokens[token] = tokenEntry{
		planID:    plan.ID,
		planHash:  plan.Hash,
		expiresAt: a.clock.Now().Add(a.ttl),
	}
	delete(a.challenges, plan.ID)
	return token, nil
}

// Consume atomically validates and invalidates a token. It returns the plan ID
// only for the exact plan content the token was issued against.
func (a *Authorizer) Consume(ctx context.Context, token string) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	entry, ok := a.tokens[token]
	if !ok {
		return "", ErrTokenNotFound
	}
	if !a.clock.Now().Before(entry.expiresAt) {
		delete(a.tokens, token)
		return "", ErrTokenExpired
	}
	plan, err := a.plans.Get(entry.planID)
	if err != nil {
		delete(a.tokens, token)
		return "", err
	}
	if plan.Hash != entry.planHash {
		delete(a.tokens, token)
		return "", ErrTokenPlanMismatch
	}
	delete(a.tokens, token)
	return entry.planID, nil
}

func randomTokenID() (string, error) {
	var raw [16]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", fmt.Errorf("generate confirmation token: %w", err)
	}
	return "tok_" + hex.EncodeToString(raw[:]), nil
}
