'use client';

import React, { useState, useActionState } from 'react';
import Link from 'next/link';
import { signUpPartnerAction } from '@/lib/actions/auth';
import { OmniPrivLogo } from '@/components/ui/omnipriv-logo';
import { PublicFooter } from '@/components/ui/public-chrome';
import { ThemeToggle } from '@/components/theme-toggle';
import { ArrowRight, ArrowLeft, CheckCircle2, AlertCircle, Building2, Network } from 'lucide-react';
import { CountryMultiSelect } from '@/components/hierarchy/country-multi-select';

export interface SignupOptions {
  countries: { id: string; name: string; iso_code: string }[];
  /** Approved, active distributors per country (public names only). */
  distributorsByCountry: Record<string, { id: string; name: string }[]>;
}

export function PartnerSignupWizard({ options }: { options: SignupOptions }) {
  const [step, setStep] = useState<1 | 2>(1);

  const [formData, setFormData] = useState({
    registrationType: 'partner' as 'partner' | 'distributor',
    companyLegalName: '',
    website: '',
    countryId: '',
    distributorId: '',
    partnerType: 'Reseller',
    primaryFocus: 'Privileged Access Management (PAM) & AI Identity Security',
    companyDescription: '',
    fullName: '',
    email: '',
    jobTitle: '',
    phone: '',
    password: '',
    termsAccepted: false,
  });

  const [additionalCountryIds, setAdditionalCountryIds] = useState<string[]>([]);
  const [step1Errors, setStep1Errors] = useState<Record<string, string>>({});
  const [state, formAction, isPending] = useActionState(signUpPartnerAction, undefined);

  const isDistributor = formData.registrationType === 'distributor';
  const countryDistributors = options.distributorsByCountry[formData.countryId] ?? [];
  const selectedCountry = options.countries.find((c) => c.id === formData.countryId);
  const selectedDistributor = countryDistributors.find((d) => d.id === formData.distributorId);

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    const { name, value, type } = e.target;
    if (type === 'checkbox') {
      const checked = (e.target as HTMLInputElement).checked;
      setFormData((prev) => ({ ...prev, [name]: checked }));
    } else if (name === 'countryId') {
      // A distributor choice only makes sense for the country it was made in.
      setFormData((prev) => ({ ...prev, countryId: value, distributorId: '' }));
    } else {
      setFormData((prev) => ({ ...prev, [name]: value }));
    }
  };

  const setRegistrationType = (registrationType: 'partner' | 'distributor') =>
    setFormData((prev) => ({ ...prev, registrationType, distributorId: '' }));

  const validateStep1 = () => {
    const errors: Record<string, string> = {};
    if (!formData.companyLegalName.trim()) {
      errors.companyLegalName = 'Legal company name is required';
    }
    if (!formData.website.trim()) {
      errors.website = 'Company website is required';
    }
    if (!formData.countryId) {
      errors.countryId = isDistributor ? 'Select your primary operating country' : 'Select your operating country';
    }
    if (!isDistributor && !formData.partnerType) {
      errors.partnerType = 'Please select a partner type';
    }
    if (!isDistributor && countryDistributors.length > 0 && !formData.distributorId) {
      errors.distributorId = 'Select the distributor you work with in this country';
    }

    setStep1Errors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleNextStep = (e: React.MouseEvent) => {
    e.preventDefault();
    if (validateStep1()) {
      setStep(2);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <div className="relative min-h-dvh bg-page text-ink-soft flex flex-col justify-between">
      <div className="op-grid pointer-events-none absolute inset-x-0 top-0 h-[40rem]" aria-hidden="true" />
      {/* 1. Compact Branded Header */}
      <header className="sticky top-0 z-50 border-b border-line bg-surface/85 backdrop-blur-xl">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          <OmniPrivLogo variant="partner" size="md" href="/" priority />

          <div className="flex items-center gap-2 sm:gap-3 text-[0.875rem]">
            <span className="text-ink-muted hidden sm:inline">Already registered?</span>
            <Link
              href="/sign-in"
              className="group text-brand-ink font-semibold flex items-center gap-1 whitespace-nowrap"
            >
              <span>Sign in</span>
              <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
            </Link>
            <ThemeToggle />
          </div>
        </div>
      </header>

      {/* 2. Main Registration Experience */}
      <main className="relative flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
        {/* Dominant Form Surface */}
        <div className="bg-surface border border-line rounded-2xl shadow-[0_24px_60px_-32px_rgba(10,22,40,0.35)] dark:shadow-none overflow-hidden">
          {/* Form Header with Integrated Horizontal Stepper */}
          <div className="p-5 sm:p-8 border-b border-line">
            <div className="space-y-2">
              <span className="op-eyebrow">{isDistributor ? 'Distributor registration' : 'Partner registration'}</span>
              <h1 className="font-heading text-[1.625rem] sm:text-[2rem] font-bold tracking-[-0.03em] text-ink">
                {isDistributor ? 'Register as an OmniPriv Distributor' : 'Create Your OmniPriv Partner Account'}
              </h1>
              <p className="text-[0.9375rem] text-ink-muted max-w-xl leading-relaxed">
                {isDistributor
                  ? 'Apply to distribute OmniPriv in one or more countries. Each country is reviewed by its OmniPriv country manager; additional countries also need Global Admin approval.'
                  : 'Register your organization to access Deal Registration, guaranteed margin protection, renewals, and enterprise enablement.'}
              </p>
            </div>

            {/* Calm Integrated Stepper */}
            <div className="mt-7 grid grid-cols-2 gap-4 border-t border-line pt-6">
              <button
                type="button"
                onClick={() => setStep(1)}
                className={`flex items-center gap-3 text-left transition-all ${
                  step === 1
                    ? 'text-white'
                    : 'text-slate-400 hover:text-slate-300'
                }`}
              >
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-all shrink-0 ${
                    step === 1
                      ? 'bg-brand text-on-brand ring-4 ring-brand/20'
                      : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                  }`}
                >
                  {step > 1 ? <CheckCircle2 className="w-4 h-4" /> : '1'}
                </div>
                <div>
                  <div className="text-sm font-semibold leading-tight">Company Details</div>
                  <div className="text-xs text-slate-400 hidden sm:block">Legal entity & business model</div>
                </div>
              </button>

              <div
                className={`flex items-center gap-3 text-left transition-all ${
                  step === 2
                    ? 'text-white'
                    : 'text-slate-400'
                }`}
              >
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-all shrink-0 ${
                    step === 2
                      ? 'bg-brand text-on-brand ring-4 ring-brand/20'
                      : 'bg-surface-hover text-ink-muted border border-line'
                  }`}
                >
                  2
                </div>
                <div>
                  <div className="text-sm font-semibold leading-tight">Administrator Account</div>
                  <div className="text-xs text-slate-400 hidden sm:block">Authorized contact & credentials</div>
                </div>
              </div>
            </div>
          </div>

          {/* Form Body */}
          <div className="p-5 sm:p-8">
            {state?.error && (
              <div className="mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm flex items-start gap-3">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-rose-400" />
                <div>
                  <div className="font-semibold text-rose-200">Registration Failed</div>
                  <div className="text-xs mt-0.5">{state.error}</div>
                </div>
              </div>
            )}

            <form action={formAction} className="space-y-6">
              {/* Hidden inputs to preserve step 1 data across multi-step flow */}
              <input type="hidden" name="companyLegalName" value={formData.companyLegalName} />
              <input type="hidden" name="website" value={formData.website} />
              <input type="hidden" name="registrationType" value={formData.registrationType} />
              <input type="hidden" name="countryId" value={formData.countryId} />
              <input type="hidden" name="distributorId" value={isDistributor ? '' : formData.distributorId} />
              <input type="hidden" name="additionalCountryIds" value={isDistributor ? additionalCountryIds.join(',') : ''} />
              <input type="hidden" name="partnerType" value={isDistributor ? 'Distributor' : formData.partnerType} />
              <input type="hidden" name="primaryFocus" value={formData.primaryFocus} />
              <input type="hidden" name="companyDescription" value={formData.companyDescription} />

              {/* STEP 1: COMPANY PROFILE */}
              {step === 1 && (
                <div className="space-y-5 portal-stagger-item">
                  <fieldset>
                    <legend className="block text-[0.8125rem] font-semibold text-ink-soft mb-1.5">
                      Registering as <span className="text-brand-ink">*</span>
                    </legend>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {(
                        [
                          { value: 'partner', title: 'Partner', text: 'Resell, deploy or manage OmniPriv through an authorized distributor.', Icon: Building2 },
                          { value: 'distributor', title: 'Distributor', text: 'Distribute OmniPriv and manage a partner network in one or more countries.', Icon: Network },
                        ] as const
                      ).map(({ value, title, text, Icon }) => {
                        const checked = formData.registrationType === value;
                        return (
                          <label
                            key={value}
                            className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer transition-colors ${
                              checked ? 'border-brand/60 bg-brand/[0.06]' : 'border-line bg-surface-muted hover:border-brand/30'
                            }`}
                          >
                            <input
                              type="radio"
                              name="registrationTypeChoice"
                              value={value}
                              checked={checked}
                              onChange={() => setRegistrationType(value)}
                              className="mt-1 h-4 w-4 accent-[#00B8DB]"
                            />
                            <span>
                              <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                                <Icon className="h-4 w-4 text-brand-ink" /> {title}
                              </span>
                              <span className="block text-xs text-ink-muted mt-0.5 leading-relaxed">{text}</span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div>
                      <label htmlFor="companyLegalName" className="block text-[0.8125rem] font-semibold text-ink-soft mb-1.5">
                        Legal Company Name <span className="text-brand-ink">*</span>
                      </label>
                      <input
                        id="companyLegalName"
                        name="companyLegalName"
                        type="text"
                        required
                        value={formData.companyLegalName}
                        onChange={handleInputChange}
                        placeholder="Apex Cyber Defense Ltd"
                        className="w-full h-12 px-4 rounded-xl bg-field border border-field-line hover:border-line-strong text-ink text-base sm:text-[0.9375rem] placeholder:text-ink-subtle focus:outline-none focus:border-brand/70 focus:ring-2 focus:ring-brand/20 transition-colors"
                      />
                      {(step1Errors.companyLegalName || state?.fieldErrors?.companyLegalName?.[0]) && (
                        <p className="mt-1 text-xs text-rose-400 font-medium">
                          {step1Errors.companyLegalName || state?.fieldErrors?.companyLegalName?.[0]}
                        </p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="website" className="block text-[0.8125rem] font-semibold text-ink-soft mb-1.5">
                        Company Website <span className="text-brand-ink">*</span>
                      </label>
                      <input
                        id="website"
                        name="website"
                        type="text"
                        required
                        value={formData.website}
                        onChange={handleInputChange}
                        placeholder="apexcyber.com"
                        className="w-full h-12 px-4 rounded-xl bg-field border border-field-line hover:border-line-strong text-ink text-base sm:text-[0.9375rem] placeholder:text-ink-subtle focus:outline-none focus:border-brand/70 focus:ring-2 focus:ring-brand/20 transition-colors"
                      />
                      {(step1Errors.website || state?.fieldErrors?.website?.[0]) && (
                        <p className="mt-1 text-xs text-rose-400 font-medium">
                          {step1Errors.website || state?.fieldErrors?.website?.[0]}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div>
                      <label htmlFor="countryId" className="block text-[0.8125rem] font-semibold text-ink-soft mb-1.5">
                        {isDistributor ? 'Primary Operating Country' : 'Operating Country'} <span className="text-brand-ink">*</span>
                      </label>
                      <select
                        id="countryId"
                        name="countryId"
                        required
                        value={formData.countryId}
                        onChange={handleInputChange}
                        className="w-full h-12 px-4 rounded-xl bg-field border border-field-line hover:border-line-strong text-ink text-base sm:text-[0.9375rem] cursor-pointer focus:outline-none focus:border-brand/70 focus:ring-2 focus:ring-brand/20 transition-colors"
                      >
                        <option value="" disabled>
                          Select a country
                        </option>
                        {options.countries.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      {(step1Errors.countryId || state?.fieldErrors?.countryId?.[0]) && (
                        <p className="mt-1 text-xs text-rose-400 font-medium">
                          {step1Errors.countryId || state?.fieldErrors?.countryId?.[0]}
                        </p>
                      )}
                    </div>

                    {isDistributor ? (
                      <div className="text-xs text-ink-muted leading-relaxed self-end pb-1">
                        Your primary country is reviewed by its OmniPriv country manager. Add more countries below; each is approved separately.
                      </div>
                    ) : (
                      <div>
                        <label htmlFor="partnerType" className="block text-[0.8125rem] font-semibold text-ink-soft mb-1.5">
                          Partner Organization Type <span className="text-brand-ink">*</span>
                        </label>
                        <select
                          id="partnerType"
                          name="partnerType"
                          value={formData.partnerType}
                          onChange={handleInputChange}
                          className="w-full h-12 px-4 rounded-xl bg-field border border-field-line hover:border-line-strong text-ink text-base sm:text-[0.9375rem] cursor-pointer focus:outline-none focus:border-brand/70 focus:ring-2 focus:ring-brand/20 transition-colors"
                        >
                          <option value="Reseller">Reseller (VAR)</option>
                          <option value="System Integrator">System Integrator (SI / Consulting)</option>
                          <option value="MSP / MSSP">MSP / MSSP (Managed Security Services)</option>
                          <option value="Technology Partner">Technology Partner (Alliance / ISV)</option>
                        </select>
                      </div>
                    )}
                  </div>

                  {!isDistributor && formData.countryId && (
                    <div>
                      {countryDistributors.length > 0 ? (
                        <>
                          <label htmlFor="distributorId" className="block text-[0.8125rem] font-semibold text-ink-soft mb-1.5">
                            Authorized Distributor <span className="text-brand-ink">*</span>
                          </label>
                          <select
                            id="distributorId"
                            name="distributorId"
                            required
                            value={formData.distributorId}
                            onChange={handleInputChange}
                            className="w-full h-12 px-4 rounded-xl bg-field border border-field-line hover:border-line-strong text-ink text-base sm:text-[0.9375rem] cursor-pointer focus:outline-none focus:border-brand/70 focus:ring-2 focus:ring-brand/20 transition-colors"
                          >
                            <option value="" disabled>
                              Select your distributor in {selectedCountry?.name}
                            </option>
                            {countryDistributors.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                          </select>
                          <p className="mt-1 text-xs text-ink-subtle">
                            Only distributors authorized by OmniPriv in {selectedCountry?.name} are listed. They review and approve your registration.
                          </p>
                        </>
                      ) : (
                        <div className="p-3.5 rounded-xl bg-surface-muted border border-line text-xs text-ink-muted leading-relaxed">
                          There is no authorized OmniPriv distributor in {selectedCountry?.name} yet, so you will register directly with OmniPriv and can start working immediately.
                        </div>
                      )}
                      {(step1Errors.distributorId || state?.fieldErrors?.distributorId?.[0]) && (
                        <p className="mt-1 text-xs text-rose-400 font-medium">
                          {step1Errors.distributorId || state?.fieldErrors?.distributorId?.[0]}
                        </p>
                      )}
                    </div>
                  )}

                  {isDistributor && (
                    <CountryMultiSelect
                      countries={options.countries}
                      label="Additional Countries (optional)"
                      excludeIds={formData.countryId ? [formData.countryId] : []}
                      defaultSelected={additionalCountryIds}
                      onChange={(ids) => setAdditionalCountryIds(ids.filter((id) => id !== formData.countryId))}
                      emitHiddenInputs={false}
                      helperText="Additional countries need country manager and OmniPriv Global Admin approval. You can also request countries later."
                    />
                  )}

                  <div>
                    <label htmlFor="primaryFocus" className="block text-[0.8125rem] font-semibold text-ink-soft mb-1.5">
                      Primary Business Focus
                    </label>
                    <input
                      id="primaryFocus"
                      name="primaryFocus"
                      type="text"
                      value={formData.primaryFocus}
                      onChange={handleInputChange}
                      placeholder="Privileged Access Management (PAM), Cloud Security, Identity Governance"
                      className="w-full h-12 px-4 rounded-xl bg-field border border-field-line hover:border-line-strong text-ink text-base sm:text-[0.9375rem] placeholder:text-ink-subtle focus:outline-none focus:border-brand/70 focus:ring-2 focus:ring-brand/20 transition-colors"
                    />
                  </div>

                  <div>
                    <label htmlFor="companyDescription" className="block text-[0.8125rem] font-semibold text-ink-soft mb-1.5">
                      Brief Organization Overview <span className="text-slate-500 text-xs font-normal">(Optional)</span>
                    </label>
                    <textarea
                      id="companyDescription"
                      name="companyDescription"
                      rows={3}
                      value={formData.companyDescription}
                      onChange={handleInputChange}
                      placeholder="Brief summary of your cybersecurity practice, target verticals, or commercial regions..."
                      className="w-full p-4 rounded-xl bg-field border border-field-line hover:border-line-strong text-ink text-base sm:text-[0.9375rem] placeholder:text-ink-subtle focus:outline-none focus:border-brand/70 focus:ring-2 focus:ring-brand/20 transition-colors resize-none"
                    />
                  </div>

                  <div className="pt-5 border-t border-line flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="text-[0.8125rem] text-ink-subtle text-center sm:text-left">
                      Step 1 of 2: Company Details
                    </div>
                    <button
                      type="button"
                      onClick={handleNextStep}
                      className="w-full sm:w-auto min-h-12 py-2.5 px-6 rounded-[10px] bg-brand hover:bg-brand-hover text-on-brand font-semibold text-[0.9375rem] transition-colors inline-flex items-center justify-center gap-2 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_24px_-10px_rgba(0,184,219,0.6)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                    >
                      <span>Continue to Administrator Account</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 2: PARTNER OWNER ACCOUNT */}
              {step === 2 && (
                <div className="space-y-5 portal-stagger-item">
                  {/* Selected Company Summary */}
                  <div className="p-4 rounded-xl bg-surface-muted border border-line flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs text-slate-400">Registering Organization</div>
                      <div className="text-sm font-semibold text-white">
                        {formData.companyLegalName}{' '}
                        <span className="text-xs font-normal text-slate-400">
                          ({isDistributor ? 'Distributor' : formData.partnerType})
                        </span>
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {selectedCountry?.name}
                        {isDistributor && additionalCountryIds.length > 0 && ` + ${additionalCountryIds.length} more`}
                        {!isDistributor && selectedDistributor && ` · via ${selectedDistributor.name} (approval required)`}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="text-[0.8125rem] font-semibold text-brand-ink hover:underline underline-offset-2"
                    >
                      Change
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div>
                      <label htmlFor="fullName" className="block text-[0.8125rem] font-semibold text-ink-soft mb-1.5">
                        Administrator Full Name <span className="text-brand-ink">*</span>
                      </label>
                      <input
                        id="fullName"
                        name="fullName"
                        type="text"
                        required
                        value={formData.fullName}
                        onChange={handleInputChange}
                        placeholder="Alex Morgan"
                        className="w-full h-12 px-4 rounded-xl bg-field border border-field-line hover:border-line-strong text-ink text-base sm:text-[0.9375rem] placeholder:text-ink-subtle focus:outline-none focus:border-brand/70 focus:ring-2 focus:ring-brand/20 transition-colors"
                      />
                      {state?.fieldErrors?.fullName?.[0] && (
                        <p className="mt-1 text-xs text-rose-400 font-medium">{state.fieldErrors.fullName[0]}</p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="email" className="block text-[0.8125rem] font-semibold text-ink-soft mb-1.5">
                        Business Work Email <span className="text-brand-ink">*</span>
                      </label>
                      <input
                        id="email"
                        name="email"
                        type="email"
                        required
                        value={formData.email}
                        onChange={handleInputChange}
                        placeholder="alex@apexcyber.com"
                        className="w-full h-12 px-4 rounded-xl bg-field border border-field-line hover:border-line-strong text-ink text-base sm:text-[0.9375rem] placeholder:text-ink-subtle focus:outline-none focus:border-brand/70 focus:ring-2 focus:ring-brand/20 transition-colors"
                      />
                      {state?.fieldErrors?.email?.[0] && (
                        <p className="mt-1 text-xs text-rose-400 font-medium">{state.fieldErrors.email[0]}</p>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div>
                      <label htmlFor="jobTitle" className="block text-[0.8125rem] font-semibold text-ink-soft mb-1.5">
                        Job Title
                      </label>
                      <input
                        id="jobTitle"
                        name="jobTitle"
                        type="text"
                        value={formData.jobTitle}
                        onChange={handleInputChange}
                        placeholder="VP of Alliances / Practice Lead"
                        className="w-full h-12 px-4 rounded-xl bg-field border border-field-line hover:border-line-strong text-ink text-base sm:text-[0.9375rem] placeholder:text-ink-subtle focus:outline-none focus:border-brand/70 focus:ring-2 focus:ring-brand/20 transition-colors"
                      />
                    </div>

                    <div>
                      <label htmlFor="phone" className="block text-[0.8125rem] font-semibold text-ink-soft mb-1.5">
                        Business Phone Number
                      </label>
                      <input
                        id="phone"
                        name="phone"
                        type="tel"
                        value={formData.phone}
                        onChange={handleInputChange}
                        placeholder="+1 (555) 019-2834"
                        className="w-full h-12 px-4 rounded-xl bg-field border border-field-line hover:border-line-strong text-ink text-base sm:text-[0.9375rem] placeholder:text-ink-subtle focus:outline-none focus:border-brand/70 focus:ring-2 focus:ring-brand/20 transition-colors"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="password" className="block text-[0.8125rem] font-semibold text-ink-soft mb-1.5">
                      Account Password <span className="text-brand-ink">*</span>
                    </label>
                    <input
                      id="password"
                      name="password"
                      type="password"
                      required
                      value={formData.password}
                      onChange={handleInputChange}
                      placeholder="At least 10 characters, with letters and numbers"
                      className="w-full h-12 px-4 rounded-xl bg-field border border-field-line hover:border-line-strong text-ink text-base sm:text-[0.9375rem] placeholder:text-ink-subtle focus:outline-none focus:border-brand/70 focus:ring-2 focus:ring-brand/20 transition-colors"
                    />
                    {state?.fieldErrors?.password?.[0] && (
                      <p className="mt-1 text-xs text-rose-400 font-medium">{state.fieldErrors.password[0]}</p>
                    )}
                  </div>

                  <div className="pt-2">
                    <label className="flex items-start gap-3 p-4 rounded-xl bg-surface-muted border border-line cursor-pointer hover:border-brand/40 transition-colors">
                      <input
                        type="checkbox"
                        name="termsAccepted"
                        checked={formData.termsAccepted}
                        onChange={handleInputChange}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[#00B8DB] cursor-pointer"
                      />
                      <span className="text-[0.8125rem] text-ink-soft leading-relaxed">
                        I agree to the <span className="text-brand-ink font-semibold">OmniPriv Partner Program Agreement</span>,
                        acknowledge the Deal Protection policy rules, and confirm I am authorized to register this organization.
                      </span>
                    </label>
                    {state?.fieldErrors?.termsAccepted?.[0] && (
                      <p className="mt-1.5 text-xs text-rose-400 font-medium">
                        {state.fieldErrors.termsAccepted[0]}
                      </p>
                    )}
                  </div>

                  <div className="pt-5 border-t border-line flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      disabled={isPending}
                      className="w-full sm:w-auto h-12 px-5 rounded-[10px] border border-line-strong bg-surface text-ink hover:bg-surface-hover text-[0.9375rem] font-semibold transition-colors inline-flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Back</span>
                    </button>

                    <button
                      type="submit"
                      disabled={isPending || !formData.termsAccepted}
                      className="w-full sm:w-auto h-12 px-7 rounded-[10px] bg-brand hover:bg-brand-hover text-on-brand font-semibold text-[0.9375rem] transition-colors inline-flex items-center justify-center gap-2 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_24px_-10px_rgba(0,184,219,0.6)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:opacity-55 disabled:cursor-not-allowed"
                    >
                      {isPending ? (
                        <>
                          <span className="w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin" />
                          <span>Creating Partner Account...</span>
                        </>
                      ) : (
                        <>
                          <span>Complete Registration</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </form>
          </div>
        </div>
      </main>

      {/* 3. Enterprise Footer */}
      <PublicFooter />
    </div>
  );
}
